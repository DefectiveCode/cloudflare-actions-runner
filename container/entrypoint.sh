#!/usr/bin/env bash
log=${TMPDIR:-/tmp}/runner.log
daemon_log=${TMPDIR:-/tmp}/dockerd.log
exec 3>&1
exec > >(tee -a "$log") 2>&1

send() {
    date +%s > "$log.sent"
    tail -c 16384 "$log" | curl --silent --max-time 5 --data-binary @- http://192.0.2.1/ > /dev/null
}

trim() {
    for file in "$log" "$daemon_log"; do
        if [ -f "$file" ] && [ "$(wc -c < "$file")" -gt 1048576 ]; then
            tail -c 65536 "$file" > "$file.tail" && cat "$file.tail" > "$file"
            rm -f "$file.tail"
        fi
    done
}

report() {
    local sent='' current ticks=0
    while sleep 5; do
        trim
        ((++ticks % 6)) && continue
        current=$(tail -c 16384 "$log" | cksum)
        [ "$current" != "$sent" ] && send && sent=$current
    done
}

report &
reporter=$!

finish() {
    sleep 1
    kill "$reporter"
    trim
    local wait=$(($(cat "$log.sent" 2> /dev/null || echo 0) + 21 - $(date +%s)))
    [ "$wait" -gt 0 ] && sleep "$wait"
    send
    exit "$1"
}

sudo dockerd > >(tee -a "$daemon_log" >&3) 2>&1 &
daemon=$!
until docker info > /dev/null 2>&1; do
    if [ ! -d "/proc/$daemon" ]; then
        echo "The Docker daemon exited during startup:"
        tail -n 20 "$daemon_log"
        finish 1
    fi
    sleep 1
done

fetch_runner() {
    local deadline=$((SECONDS + RUNNER_DOWNLOAD_SECONDS))
    local url="https://github.com/actions/runner/releases/download/v$RUNNER_DOWNLOAD_VERSION/actions-runner-linux-x64-$RUNNER_DOWNLOAD_VERSION.tar.gz"
    mkdir "$staging" &&
        curl --fail --silent --show-error --location --connect-timeout 10 --max-time "$RUNNER_DOWNLOAD_SECONDS" --output "$archive" "$url" &&
        echo "$RUNNER_DOWNLOAD_SHA256  $archive" | sha256sum --check --status - &&
        timeout "$((deadline > SECONDS ? deadline - SECONDS : 1))" tar xzf "$archive" -C "$staging" &&
        [ -x "$staging/run.sh" ] && [ -d "$staging/bin" ] && [ -d "$staging/externals" ]
}

if [ -n "$RUNNER_DOWNLOAD_VERSION" ]; then
    archive=${TMPDIR:-/tmp}/actions-runner.tar.gz
    staging=.runner-download
    if fetch_runner; then
        rm -rf bin externals
        mv -f "$staging"/* .
        outcome=ok
        echo "Downloaded runner $RUNNER_DOWNLOAD_VERSION"
    else
        outcome=failed
        echo "Runner $RUNNER_DOWNLOAD_VERSION could not be downloaded; starting the built-in runner${RUNNER_BUILT_IN_EXPIRED:+, which is past GitHub’s support cutoff}"
    fi
    curl --silent --max-time 5 --request POST --header "X-Runner-Download: $outcome" http://192.0.2.1/ > /dev/null
    rm -rf "$archive" "$staging"
fi

./run.sh &
runner=$!
trap 'kill -TERM "$runner"' TERM INT
wait "$runner"
code=$?
while kill -0 "$runner" 2> /dev/null; do
    wait "$runner"
    code=$?
done
finish "$code"
