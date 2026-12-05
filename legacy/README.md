# Legacy NetScope console (archived)

This folder holds the original vanilla-JS console (`index.html`, `assets/`) and its
static nginx image. It is **no longer developed**: the maintained console is the React
build in [`../web`](../web/README.md), which is what the live site and the Docker image serve.

It still runs as-is, for reference or for hosts that cannot run a build step:

```bash
# any static server
cd legacy && python3 -m http.server 8000

# static nginx image
docker build -f legacy/Dockerfile.static -t netscope-legacy legacy
docker run --rm -p 8080:80 netscope-legacy
```

The Flask API in [`../pyapp`](../pyapp) serves this folder automatically if `web/dist`
has not been built.
