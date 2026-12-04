#!/usr/bin/env bash
log=${TMPDIR:-/tmp}/runner.log
daemon_log=${TMPDIR:-/tmp}/dockerd.log
exec 3>&1

keep() {
    local LC_ALL=C line size=0
    while IFS= read -r -n 4096 line || [ -n "$line" ]; do
        printf '%s\n' "$line"
        printf '%s\n' "$line" >> "$1"
        size=$((size + ${#line} + 1))
        if [ "$size" -ge 524288 ]; then
            mv -f "$1" "$1.1"
            size=0
        fi
    done
}

recent() {
    cat "$1.1" "$1" 2> /dev/null
}

exec > >(keep "$log") 2>&1

send() {
    recent "$log" | tail -c 16384 | curl --silent --max-time 5 "$@" --data-binary @- http://192.0.2.1/ > /dev/null
}

report() {
    local sent='' current
    while sleep 30; do
        current=$(recent "$log" | tail -c 16384 | cksum)
        [ "$current" != "$sent" ] && send && sent=$current
    done
}

report &
reporter=$!

finish() {
    sleep 1
    kill "$reporter" 2> /dev/null || true
    send --header 'X-Runner-Final: 1' || true
    exit "$1"
}

sudo dockerd > >(keep "$daemon_log" >&3) 2>&1 &
daemon=$!
until docker info > /dev/null 2>&1; do
    if [ ! -d "/proc/$daemon" ]; then
        echo "The Docker daemon exited during startup:"
        recent "$daemon_log" | tail -n 20
        finish 1
    fi
    sleep 1
done

remaining() {
    echo "$((deadline > SECONDS ? deadline - SECONDS : 1))"
}

fetch_runner() {
    local url="https://github.com/actions/runner/releases/download/v$RUNNER_DOWNLOAD_VERSION/actions-runner-linux-x64-$RUNNER_DOWNLOAD_VERSION.tar.gz"
    mkdir "$staging" &&
        curl --fail --silent --show-error --location --connect-timeout 10 --max-time "$(remaining)" --output "$archive" "$url" &&
        echo "$RUNNER_DOWNLOAD_SHA256  $archive" | timeout "$(remaining)" sha256sum --check --status - &&
        timeout "$(remaining)" tar xzf "$archive" -C "$staging" &&
        [ -x "$staging/run.sh" ] && [ -d "$staging/bin" ] && [ -d "$staging/externals" ]
}

activate() {
    local name
    mkdir "$previous" || return 1
    for name in "$staging"/*; do
        name=${name##*/}
        if [ -e "$name" ]; then mv "$name" "$previous/" || return 1; fi
        mv "$staging/$name" "$name" || return 1
    done
}

restore() {
    local path
    for path in "$previous"/*; do
        [ -e "$path" ] || continue
        rm -rf "${path##*/}" && mv "$path" .
    done
}

if [ -n "$RUNNER_DOWNLOAD_VERSION" ]; then
    archive=${TMPDIR:-/tmp}/actions-runner.tar.gz
    staging=.runner-download
    previous=.runner-previous
    deadline=$((SECONDS + RUNNER_DOWNLOAD_SECONDS))
    if fetch_runner && activate; then
        outcome=ok
        echo "Downloaded runner $RUNNER_DOWNLOAD_VERSION"
    else
        restore
        outcome=failed
        echo "Runner $RUNNER_DOWNLOAD_VERSION could not be downloaded; starting the built-in runner${RUNNER_BUILT_IN_EXPIRED:+, which is past GitHub’s support cutoff}"
    fi
    curl --silent --max-time 5 --request POST --header "X-Runner-Download: $outcome" http://192.0.2.1/ > /dev/null || true
    rm -rf "$archive" "$staging" "$previous"
fi

./run.sh &
runner=$!
trap 'kill -TERM "$runner"' TERM INT
code=0
wait "$runner" || code=$?
while kill -0 "$runner" 2> /dev/null; do
    code=0
    wait "$runner" || code=$?
done
finish "$code"
