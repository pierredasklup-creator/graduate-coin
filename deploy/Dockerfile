# One image for the whole Bitcoin side: Bitcoin Core, ord and the Graduate worker.
# Works on ARM (Oracle Ampere) and x86. The first build compiles ord and the worker
# from source and takes 30-60 minutes; later builds reuse the cache.
FROM rust:1-bookworm AS build
ARG ORD_VERSION=0.23.3
RUN cargo install ord --version ${ORD_VERSION} --locked --root /out
WORKDIR /src
COPY . .
RUN cargo build --release -p graduate-worker && cp target/release/graduate-worker /out/bin/

FROM debian:bookworm-slim
ARG BITCOIN_VERSION=29.0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl libssl3 && rm -rf /var/lib/apt/lists/*
# Official Bitcoin Core release, checked against the published SHA256SUMS.
RUN set -eux; \
    case "$(uname -m)" in aarch64) a=aarch64-linux-gnu ;; x86_64) a=x86_64-linux-gnu ;; *) echo "unsupported arch"; exit 1 ;; esac; \
    cd /tmp; f="bitcoin-${BITCOIN_VERSION}-${a}.tar.gz"; \
    curl -fsSLO "https://bitcoincore.org/bin/bitcoin-core-${BITCOIN_VERSION}/${f}"; \
    curl -fsSLO "https://bitcoincore.org/bin/bitcoin-core-${BITCOIN_VERSION}/SHA256SUMS"; \
    sha256sum --ignore-missing -c SHA256SUMS; \
    tar xzf "$f"; install -m755 "bitcoin-${BITCOIN_VERSION}/bin/bitcoind" "bitcoin-${BITCOIN_VERSION}/bin/bitcoin-cli" /usr/local/bin/; \
    rm -rf /tmp/*
COPY --from=build /out/bin/ord /out/bin/graduate-worker /usr/local/bin/
