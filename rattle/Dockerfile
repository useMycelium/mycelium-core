FROM rust:1.85.1-bookworm AS build
WORKDIR /build
RUN git init -q && git fetch --depth=1 https://github.com/RattleSolana/rattlec.git 109dccc01e11351735b1d96b33fba8f4c6960118 && git checkout --detach FETCH_HEAD && test "$(git rev-parse HEAD)" = "109dccc01e11351735b1d96b33fba8f4c6960118"
COPY compiler.sha256 runner.rs ./
RUN sha256sum -c compiler.sha256 && CARGO_PKG_VERSION=0.4.0 rustc --edition=2021 --crate-type=rlib --crate-name rattlec -O compiler/src/lib.rs -o librattlec.rlib && rustc --edition=2021 -O runner.rs --extern rattlec=librattlec.rlib -o /build/myc-rattle
FROM debian:bookworm-slim
COPY --from=build /build/myc-rattle /usr/local/bin/myc-rattle
USER 10001:10001
ENTRYPOINT ["/usr/local/bin/myc-rattle"]
