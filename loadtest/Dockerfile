# k6 with the test scripts; built for arm64 (Fargate Graviton) by scripts/loadtest.sh.
FROM grafana/k6:2.4.0
WORKDIR /scripts
COPY *.js ./
ENTRYPOINT ["k6", "run"]
CMD ["smoke.js"]
