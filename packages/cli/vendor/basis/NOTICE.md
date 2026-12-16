# Basis Universal encoder

`basis_encoder.js` and `basis_encoder.wasm` are the Basis Universal encoder built for WebAssembly, as the npm
package `ktx2-encoder` 0.6.0 ships it (`dist/basis`), unchanged: Basis Universal at commit
1b33fd5098c6e7b58324146b8f5518cbb4cdfb72, built with Emscripten 4.0.15, without threads, with KTX2 and Zstandard.
`basis_encoder.wasm` has SHA-256 9807719e87cf3d979b0d69ae7112eb88aec6a0e0206c0b2d00dc0bed0d581b80. They are under the
Apache License 2.0 (`LICENSE.txt` here), not the upload command's MIT license. `zaisma upload` runs them
(`../../picture-compression-worker.mjs`) to compress a game's pictures for the graphics card.

The attribution notice Basis Universal asks redistributions to carry (Apache License 2.0, §4(d)):

```
Basis Universal™ Supercompressed GPU Texture Compression Library

Copyright © 2016–2026 Binomial LLC.
All rights reserved except as granted under the Apache 2.0 license
(https://github.com/BinomialLLC/basis_universal/blob/master/LICENSE).
"Basis Universal" is a trademark of Binomial LLC.

The documents in the Basis Universal wiki, and the Basis Universal library,
example, and tool source code, fall under the Apache 2.0 license, unless
otherwise explicitly indicated.

Redistributions or derivative works must include a readable copy of the
attribution notices from this NOTICE file (see Apache License 2.0 §4(d)).
```

The encoder links Zstandard (BSD-3-Clause, © Meta Platforms, Inc.), whose license is in `ZSTD-LICENSE.txt` here.
