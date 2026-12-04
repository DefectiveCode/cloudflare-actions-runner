#!/usr/bin/env bash
sudo dockerd &
daemon=$!
until docker info > /dev/null 2>&1; do
    [ -d "/proc/$daemon" ] || exit 1
    sleep 1
done

if [ -n "$RUNNER_DOWNLOAD_VERSION" ]; then
    archive=/tmp/actions-runner.tar.gz
    url="https://github.com/actions/runner/releases/download/v$RUNNER_DOWNLOAD_VERSION/actions-runner-linux-x64-$RUNNER_DOWNLOAD_VERSION.tar.gz"
    if curl --fail --silent --show-error --location --output "$archive" "$url" && echo "$RUNNER_DOWNLOAD_SHA256  $archive" | sha256sum --check --status; then
        rm -rf bin externals
        tar xzf "$archive"
        echo "Downloaded runner $RUNNER_DOWNLOAD_VERSION"
    else
        echo "Runner $RUNNER_DOWNLOAD_VERSION could not be downloaded; starting the built-in runner"
    fi
    rm -f "$archive"
fi

exec ./run.sh
