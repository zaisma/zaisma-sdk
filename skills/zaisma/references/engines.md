# Engine exports

Open this when the game is a web export from Godot, Unity, Unreal or another engine. The export runs on Zaisma as it is; what usually needs changing is online play, threads and how a big game loads. `zaisma check` and `check_game` name the engine (`engine_export`) and point at its part here.

## What every engine shares

- **A browser has no UDP and can't host.** A game in a browser can't open a UDP socket or listen for connections, so an engine's built-in "host a match" and UDP transports (ENet, KCP, LiteNetLib, Unity Transport over UDP) don't run there. Online play goes one of three ways:
  1. **Zaisma's rooms** (`Zaisma.joinRoom()`), called from the engine's JavaScript bridge. With `multiplayer_mode` `relay`, Zaisma passes each message to the others and the room's first player is its host, like a listen server, with no server code; with `dedicated_server` (Dedicated server; `own`, its old name, still works), your game server holds the official state and checks every move (`multiplayer.md`, `game-server.md`).
  2. **WebSockets to a server of your own** (`wss://`), listed in the game's `own_server_urls`. The browser is a client only; the server can be the engine's own headless build.
  3. **WebRTC between players**, which works unchanged: Zaisma sends every connection through its relay, so players never see each other's address, and devices on the same Wi-Fi connect straight to each other by names their network hides. Its signalling still needs a server: a Zaisma room, or one of your own.
- **Test online play on this computer first.** `npx @zaisma/cli play-locally` runs the game, its rooms and its game server with the same SDK and game page as Zaisma; the bench's Add a player opens a second player.
- **"Zaisma couldn't check this browser"** (`unchecked`) means the game page couldn't get the player a pass for online play: Cloudflare's check on Play didn't answer (shields, a blocker extension, or a network that blocks Cloudflare), or the game was opened outside its game page (the files' own address, a frame of another site). Its page at zaisma.com/developers/errors/unchecked lists the fixes. Rooms and the WebRTC relay both need the pass.
- **Threads cost players.** A build with threads (SharedArrayBuffer) runs only in Chrome and Edge on computers and Android. Export without them to reach every browser.
- **Big games load in pieces** (`loading.md`): a small first download that draws a menu, then the rest.
- **The SDK goes in the export's page:** `<script src="_zaisma/v1.js"></script>` in its `<head>`, through the engine's own way of adding to the page (below).

## Godot

**Export.** Godot 4.3 or newer, with Thread Support off in the Web export preset (the default): 4.0 to 4.2 always need threads. The web export uses the Compatibility renderer. A Godot 4 project written in C# can't export for the web yet; check Godot's notes for the version you use. Add the SDK in the preset's HTML, Head Include: `<script src="_zaisma/v1.js"></script>`.

**Online play.** Godot's own multiplayer has a host and clients. In a browser:

- `ENetMultiplayerPeer` doesn't run at all (UDP).
- `WebSocketMultiplayerPeer` runs as a client only: `create_client("wss://play.example.com")` to a server of your own (a headless Godot export works), listed in `own_server_urls`. `create_server` fails in a browser.
- `WebRTCMultiplayerPeer` runs, through Zaisma's relay; send its offers, answers and candidates over a Zaisma room.
- **Zaisma's rooms** need no server of your own: call the SDK through `JavaScriptBridge` (Godot 3: the `JavaScript` singleton). Keep messages as JSON text, which crosses the bridge as it is:

```gdscript
var zaisma := JavaScriptBridge.get_interface("Zaisma")
var room = null
# JavaScript calls these with an Array of its arguments; keep them in variables, or they're freed.
var _on_join := JavaScriptBridge.create_callback(_joined)
var _on_fail := JavaScriptBridge.create_callback(_failed)
var _on_message := JavaScriptBridge.create_callback(_message)

func _ready() -> void:
	zaisma.joinRoom().then(_on_join).catch(_on_fail)

func _joined(arguments: Array) -> void:
	room = arguments[0]
	room.on("message", _on_message)

func _failed(arguments: Array) -> void:
	var error = arguments[0]
	show_error(str(error.message))  # error.code and error.helpUrl say why and where to read about it

func _message(arguments: Array) -> void:
	var message = JSON.parse_string(str(arguments[0]))  # with the relay, arguments[1] is who sent it

func send_move(move: Dictionary) -> void:
	room.send(JSON.stringify(move))
```

To keep Godot's RPCs and `MultiplayerSynchronizer`, write a `MultiplayerPeerExtension` whose packets go through `room.sendBytes` and the room's `bytes` event; the room's host (`room.hostPlayerId` with the relay) plays the server's part.

**Loading in pieces.** Export the levels as their own `.pck` files (an export preset per pack, Export PCK/ZIP), download each with `HTTPRequest` when it's needed, write it outside `user://` (a path like `/tmp/level-2.pck`, kept in memory), and load it with `ProjectSettings.load_resource_pack()`. Godot keeps `user://` in IndexedDB, which cloud saves mirror and cap at 5 MB, so a pack there breaks the player's saves. Test it in play-locally.

**Saves.** Files in `user://` (the `/userfs` database) become cloud saves with no code, up to 5 MB in all: keep only progress there. Screenshots, `.tres` resources, downloads and packs fill it fast: write them to `/tmp`, or to a folder with "cache" in its name, which saves skip, as they skip `.log` files in `user://logs`. Past 5 MB, `get_stats`' `over_limit_saves` names the biggest files by path (saves.md, The 5 MB).

## Unity

**Export.** WebGL (or Web) build, Native C/C++ Multithreading off (the default). Compression is fine: the upload command unpacks `.br`, `.gz` and `.unityweb`. Add the SDK through a WebGL template's `index.html`: `<script src="_zaisma/v1.js"></script>`.

**Online play.** UDP transports (Unity Transport over UDP, Mirror's KCP, LiteNetLib) don't run in WebGL. Use Unity Transport or Mirror with a WebSocket transport as a client of a server of your own (a Linux server build), or Zaisma's rooms through a `.jslib` plugin that calls `Zaisma.joinRoom()` and passes messages back with `SendMessage` (or a callback set by `[MonoPInvokeCallback]`), as JSON text.

**Loading in pieces.** Addressables (or AssetBundles) loaded from the game's own files, the first scene in the main build.

## Unreal Engine

**Export.** Unreal 5.9 and newer, Platforms > Wasm > Package Project, a Shipping build. Upload the `Wasm` folder it makes (the one with `index.html`); `zaisma upload` unpacks its `.br` copies and leaves out its `FileOpenOrder` logs and `_headers`. Add the SDK in the packaged `index.html`'s `<head>`: `<script src="_zaisma/v1.js"></script>`.

**Browsers.** Unreal's web build draws with WebGPU and always shares memory between threads (SharedArrayBuffer), even single-threaded, so on Zaisma it plays in Chrome and Edge on computers and Android, and the game page tells Safari, Firefox, iPhone and iPad players it needs Chrome or Edge. Its data cache (`sw.js`, a service worker) doesn't run on Zaisma: the game loads without it, and the browser's cache keeps its files for the next visit.

**Online play.** A web build has no IP net driver yet, so Unreal's own replication can't join a server from a browser. Use Zaisma's rooms from JavaScript (a JavaScript library the game calls through `EM_JS`, or the page's own script), or WebSockets to a server of your own.

**Size.** A Shipping build of a small project is about 230 MB unpacked, most of it the game's `.wasm`, which players download compressed (about a fifth of that). Files can be up to 500 MB each.

## Other engines

Every engine below exports a folder that runs on Zaisma as it is; online play goes one of the three ways above, from the engine's JavaScript bridge.

- **Defold:** HTML5 bundle; Zaisma's rooms through a native extension's JavaScript, or WebSockets to your own server (the websocket extension).
- **Construct:** web export; Zaisma's rooms from a script, or the Multiplayer plugin, whose WebRTC goes through Zaisma's relay with its signalling server.
- **GameMaker:** HTML5 export; Zaisma's rooms through a JavaScript extension, or WebSockets to your own server. Its plain network functions can't run in a browser.
- **Rust (Bevy, macroquad, wasm-bindgen):** Zaisma's rooms through `wasm-bindgen`, or WebSockets to your own server; UDP crates can't run in a browser. Build without the `atomics` target feature.
- **Emscripten (C or C++: raylib, SDL and the like):** Zaisma's rooms through `EM_JS` or `emscripten_run_script`, or Emscripten's WebSockets to your own server; plain sockets can't run in a browser. Build without `-pthread`.
