FROM golang:1.27.5-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY gen ./gen
COPY migrations ./migrations
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/core ./cmd/core

FROM alpine:3.25
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 chat
USER chat
COPY --from=build /out/core /usr/local/bin/core
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/core"]
