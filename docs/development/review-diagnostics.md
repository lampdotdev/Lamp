# Review diagnostics

A review runs in a workspace that is not the author's. When a check fails there, the first question is
whether the change caused it or the workspace did: a missing framework, a port already taken, a service
that is not running. Recording the workspace once per review answers that question before it is asked.

## What every review records

Before a review is concluded, run this once in the workspace and keep its output. It is short and read-only.

```sh
id; hostname; uname -sm; pwd; ls -1 | head
```

Paste the output verbatim under a `Verification output` heading in the review. Keep the lines in the order
they came out. The command only looks; it starts nothing and writes nothing.
