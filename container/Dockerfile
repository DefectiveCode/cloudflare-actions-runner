FROM ghcr.io/actions/actions-runner:2.338.2@sha256:4037925f16bd0626196684aff1853dabd242675c82efe08f0a2d376694738d19
WORKDIR /home/runner
USER runner
ENTRYPOINT ["/bin/sh", "-c", "exec env -u JIT_CONFIG ./run.sh --jitconfig \"$JIT_CONFIG\""]
