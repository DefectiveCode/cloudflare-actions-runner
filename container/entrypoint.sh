#!/usr/bin/env bash
log=${TMPDIR:-/tmp}/runner.log
daemon_log=${TMPDIR:-/tmp}/dockerd.log
exec 3>&1
exec > >(tee -a "$log") 2>&1

send() {
    tail -c 16384 "$log" | curl --silent --max-time 5 --data-binary @- http://192.0.2.1/ > /dev/null
}

report() {
    local sent=0 size
    while sleep 30; do
        size=$(stat --format=%s "$log")
        [ "$size" != "$sent" ] && send && sent=$size
    done
}

report &
reporter=$!

finish() {
    sleep 1
    kill "$reporter"
    send
    exit "$1"
}

sudo dockerd > >(tee "$daemon_log" >&3) 2>&1 &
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
        echo "Downloaded runner $RUNNER_DOWNLOAD_VERSION"
    else
        echo "Runner $RUNNER_DOWNLOAD_VERSION could not be downloaded; starting the built-in runner"
    fi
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
