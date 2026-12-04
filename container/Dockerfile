FROM ghcr.io/actions/actions-runner:2.338.2@sha256:4037925f16bd0626196684aff1853dabd242675c82efe08f0a2d376694738d19
USER root
RUN apt-get update && apt-get install -y --no-install-recommends iptables && rm -rf /var/lib/apt/lists/*
WORKDIR /home/runner
COPY --chmod=755 entrypoint.sh /usr/local/bin/runner-entrypoint
USER runner
ENTRYPOINT ["/usr/local/bin/runner-entrypoint"]
