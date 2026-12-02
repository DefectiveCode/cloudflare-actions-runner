FROM ghcr.io/actions/actions-runner:2.338.2@sha256:4037925f16bd0626196684aff1853dabd242675c82efe08f0a2d376694738d19
USER root
RUN apt-get update && apt-get install -y --no-install-recommends iptables && rm -rf /var/lib/apt/lists/*
WORKDIR /home/runner
USER runner
ENTRYPOINT ["bash", "-c", "sudo dockerd & until docker info > /dev/null 2>&1; do [ -d /proc/$! ] || exit 1; sleep 1; done; exec ./run.sh"]
