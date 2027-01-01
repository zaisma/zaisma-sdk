<!-- Made by scripts/build-skill.mjs: never edit it by hand. -->

# Developer API

One API behind the developer MCP, the upload command (`packages/cli`) and the dashboard (zaisma.com/dashboard, `apps/site/src/dashboard.ts`), so they always agree. Base: `https://zaisma.com/api/dev`. Every answer is JSON. Errors say what happened, which input, and what to do (see Errors below), and every call that changes something answers with `next_steps` (see Next steps).

Names follow [`docs/NAMING.md`](NAMING.md): each one says what it holds, what kind of value and in what unit (`file_count`, `size_bytes`, `play_duration_min`, `width_px`), times are ISO 8601 in UTC (`created_at: "2026-10-14T09:30:00.000Z"`) and come in the same way, every ID says its kind (`version_8f3k…`, `topic_9x2m…`, `post_4kq7…`; an ID of another kind is refused with `wrong_id_kind`, saying what it is and where the right one comes from), a plural is always a list, and every answer has the same keys every time (`null` when not set). Inputs are closed: a field or query parameter a call doesn't take is refused (`unknown_field`), never quietly ignored, and so is a value that isn't one of its choices; a call that takes no body refuses one (`unknown_field` for its first key, `bad_json` for anything that isn't a JSON object), though an empty body or `{}` passes. The JSON Schema of each answer is in `apps/site/src/schemas.ts`.

## The MCP

Any AI tool that supports remote MCP servers can manage your games at `https://zaisma.com/mcp`, signed in with the same API key. In Claude Code:

```bash
claude mcp add --transport http zaisma https://zaisma.com/mcp --header "Authorization: Bearer $ZAISMA_KEY"
```

Apps that can't send a key connect by signing in instead. In claude.ai: Settings → Connectors → Add custom connector, with `https://zaisma.com/mcp`; ChatGPT and other apps the same way, wherever they add a remote MCP server. It's also in the [official MCP registry](https://registry.modelcontextprotocol.io/?q=com.zaisma) as `com.zaisma/zaisma`, for apps that add servers from there. The app opens a Zaisma page where you choose what it may do and tap your passkey, then you're back in the app with every tool working. The key command above stays the way for Claude Code and the upload command.

Every tool is a call to this API (`apps/site/src/mcp.ts`): `list_games`, `create_game`, `get_game`, `get_playing_now`, `get_status`, `get_whats_on`, the showcase's `get_showcase`, `enter_showcase` and `leave_showcase` (see Bring Your Game below), the weekly jam's `get_jams`, `enter_jam` and `leave_jam` (see The weekly jam below), `update_game`, `check_game` (what Zaisma would refuse in a game and what won't work on Zaisma, before uploading; see Checking a game below), `upload_files` (small games up to 5 MB, sent as file contents), `get_version`, `update_version` (a version's notes before it's live), `publish_version` (also rolls back and publishes later), `cancel_scheduled_publish`, `end_preview_links`, `add_image`, `update_image` (the point of your key art every crop keeps), `remove_image`, `add_clip`, `remove_clip`, `set_trailer`, `update_trailer`, `remove_trailer`, `remove_key_art_video`, `set_update_page` and `remove_update_page` (a big update's own page; see Update pages below), `add_shader`, `check_shader` (a shader drawn as the check would, before it's sent; see Backgrounds below), `remove_shader`, `set_background`, `preview_game_page` (pictures of every place players meet the game, from what you're still designing; see Seeing it as players do below), `add_tester_link`, `add_game_invite`, `remove_game_invite`, `update_tester_link`, `remove_tester_link`, `get_reports`, `get_stats`, `list_testing_plays` and `get_testing_play` (see Where players stop below), `get_history`, `get_qr_code` (the game's link, or a room's, as a QR code), `export_game` (everything about a game as one .zip; see Export everything below), `get_logs` (what the game server printed, see A game server's logs below), `get_player`, `get_access` (what the key can do), `get_activity` (your account's activity, needs a full key), the inbox's `list_inbox`, `update_inbox_notice`, `delete_inbox_notice` and `set_inbox_settings`, private chats' `list_chats` and `get_chat` (read only), a game's `announce_event` and `reply_to_bug_report` (see The inbox below), `get_feedback`, `reply_to_feedback` and `report_feedback` (see Player feedback below), `list_api_keys` (your keys and connected apps with their end dates, last use and whether Zaisma turned one off; needs a full key), the sign-in apps' `list_sign_in_apps`, `create_sign_in_app`, `update_sign_in_app` and `delete_sign_in_app`, hosting credit's `get_credit`, `top_up_credit`, `refund_top_up`, `start_credit_plan`, `change_credit_plan`, `stop_credit_plan` and `get_spending_request` (see Hosting and credit below), Zaisma Pro's `get_pro`, `start_pro`, `cancel_pro`, `resume_pro` and `refund_pro` (see Zaisma Pro below), `get_storage`, `set_storage_budget`, `delete_version` and `delete_game`, `bring_back_game`, `erase_game_now`, `get_game_deletion_request` (see Storage below), the Stripe account's `get_stripe_account`, `connect_stripe_account`, `update_stripe_account` and `disconnect_stripe_account` (see Selling with the buy sheet below), the webhooks' `list_webhooks`, `create_webhook`, `update_webhook`, `delete_webhook`, `test_webhook` and `list_webhook_deliveries` (see Webhooks below), a game's secrets' `list_secrets`, `set_secret` and `delete_secret` (see Secrets below), `create_ticket_secret` (the secret a game's own server signs voice tickets with; see Voice below), the items' `list_items`, `set_item`, `remove_item`, `set_purchase_settings`, `grant_item`, `list_purchases`, `get_purchase`, `refund_purchase`, `mark_purchase_handled` and `get_player_items` (see Items and purchases below), a game's avatar items' `list_avatar_items`, `set_avatar_item`, `remove_avatar_item`, `grant_avatar_item`, `list_avatar_item_grants` and `take_back_avatar_item` (see Avatar items below), its achievements' `list_achievements`, `set_achievement`, `remove_achievement`, `award_achievement`, `list_achievement_awards` and `take_back_achievement` (see Achievements below), a game's kept rooms' `list_kept_rooms`, `delete_kept_room`, `bring_back_kept_room` and `erase_kept_room_now`, `restore_kept_room`, `undo_kept_room_restore`, `list_kept_room_restores`, `restore_every_kept_room`, `get_kept_room_restore_batch`, `undo_every_kept_room_restore` (see Kept rooms below), a game's live rooms' `list_rooms`, `get_room`, `send_room_message`, `send_to_every_room`, `list_room_messages`, `cancel_room_message`, `kick_player` and `end_room` (see Reaching live rooms below), the game database's `get_database`, `query_database`, `batch_database`, `export_database`, `import_database`, `erase_player`, `restore_database` and `undo_database_restore` (see The game database below), cloud saves' `list_saves`, `get_save`, `change_save`, `replace_save`, `reset_save`, `list_save_copies`, `get_save_copy` and `restore_save_copy` (see Cloud saves below), and the developer forum's `search_forum`, `get_topic`, `post_topic`, `message_zaisma`, `reply_to_topic`, `vote`, `rate_post`, `bookmark_post`, `report_post`, `forum_people`, `still_happening`, `flag_misplaced`, `follow_topic` and `mark_answer` (see The developer forum below), and the developer marketplace's `search_pieces`, `search_collections`, `get_collection`, `publish_collection`, `delete_collection`, `report_collection`, `list_pieces`, `get_piece`, `get_piece_version`, `read_piece_file`, `publish_piece`, `update_piece`, `add_piece_image`, `remove_piece_image`, `delete_piece_version`, `delete_piece`, `rate_piece`, `report_piece`, `list_piece_feedback`, `give_piece_feedback`, `update_piece_feedback` and `dismiss_piece_feedback` (see The developer marketplace below). Bigger builds go through the upload command. Making a game players can play private or a draft again, and ending a live room (`end_room`), need `"confirm": true`, so the AI asks you first.

Every tool has an output schema, and answers are compact JSON. Arguments are closed: one a tool doesn't take is refused (`unknown_field`, with the arguments it does take), never quietly dropped, and a missing required one is `missing_field`. A refused call is a tool result with `isError: true`, the error object below as its `structuredContent` and its message, fix and code as its text; each tool's listed output schema is its answer or that error, because MCP clients check both against it. The tools that are easy to get wrong (`update_game`, `check_game`, `upload_files`, `publish_version`, `search_forum`, `post_topic`, `change_save`, `replace_save`, `set_secret`) carry good examples in their input schema and bad ones at the end of their description.

## Teaching your AI

Zaisma teaches any AI its own workflow, the same way everywhere, from one source in the repository (`skills/zaisma/`, the open SKILL.md format):

- **The skill.** `npx @zaisma/cli skill` installs the Zaisma skill into every AI tool it finds on the computer: Claude Code (`~/.claude/skills/zaisma`), Codex (`~/.codex/skills/zaisma`), Cursor (`~/.cursor/skills/zaisma`), Gemini CLI (`~/.gemini/skills/zaisma`), and the shared `~/.agents/skills/zaisma` that several tools read. It writes only where a tool's own folder is already there (and always the shared one), lists each folder and asks once first; `--yes` skips the question, `--project` installs into the current project's folders instead, and `--folder <folder>` into one folder only. With `--json` it needs `--yes` (`install_not_confirmed` otherwise) and answers `{ installed_copies: [{ tool, folder }], skipped_tools }`. It never writes over a `zaisma` skill it didn't install (`skill_not_ours`). Every later run of any `zaisma` command updates the copies it installed to its own version, saying so in one line (with `--json`, a `skill_updates` list of `{ tool, folder, from_version, to_version }` in the answer). With no Zaisma skill on the computer (no copy in any AI tool's skills folder, in the home folder or the current one and those above it, and no Claude Code plugin), `zaisma check`, `upload` and `play-locally` say how to install it in one line on stderr, at most once a week, and never ask; with `--json`, every answer of theirs carries it as `skill_hint`: `{ message, install_command, claude_code_plugin_commands }`.
- **The Claude Code plugin,** the MCP and the skill together, from the developer tools' repository: `/plugin marketplace add zaisma/zaisma-sdk`, then `/plugin install zaisma@zaisma`.
- **The MCP's resources and prompts.** With nothing installed, any AI connected to the MCP reads the same skill: resources `zaisma://skill` (read first), `zaisma://sdk`, `zaisma://naming`, `zaisma://errors`, `zaisma://game-server` and `zaisma://developer-api` (this page), and the guides `zaisma://multiplayer`, `zaisma://loading`, `zaisma://phones`, `zaisma://saves`, `zaisma://pieces` and `zaisma://engines`, each opened only when the game needs it (`resources/list`, `resources/read`, all `text/markdown`). Three prompts start from the moments an AI starts from (`prompts/list`, `prompts/get`): `make_game` (`idea`), `publish_game` (`slug`) and `fix_problem` (`slug`, and `error_code` or `version_id`, one of them).
- **llms.txt.** `https://zaisma.com/llms.txt` answers "tell me about Zaisma" in the llms.txt format; `https://zaisma.com/llms-full.txt` is the skill, this page and the SDK reference in one file.
- **Error pages.** Every error code, the API's and the SDK's, has its own page, `https://zaisma.com/developers/errors/<code>` (the API's listed at `/developers/errors`, the SDK's in its types), with what it means and the general fix, and every error answer links it as `help_url` (an SDK error in a game, as `error.helpUrl`).

## Errors

Every error, in the API and the MCP, has the same shape:

```json
{"error": {"code": "bad_play_modes", "message": "The online mode's play_style is missing or isn't co-op, versus or both.", "field": "play_modes[1].play_style", "fix": "Give play_style: co-op (together), versus (against each other) or both, like { \"mode\": \"online\", \"minimum_player_count\": 2, \"maximum_player_count\": 4, \"play_style\": \"co-op\" }.", "message_for_people": "One of the ways to play isn't one Zaisma knows. Check Players and save again.", "retry_after_sec": null, "help_url": "https://zaisma.com/developers/errors/bad_play_modes"}}
```

- `code`: stable, one problem per code, from the list below; search the forum with it (`search_forum`) to find others who hit it. Codes named `bad_<field>` mean that input's value isn't one the call takes.
- `message`: what happened, in one sentence.
- `field`: the input at fault, with its place in a list when it's in one (`files[3].path`, `debug_context.call`), or `null`.
- `fix`: what to do about it, naming the call or the value when there is one. A code that means a limit of Zaisma's a game may truly outgrow (`file_too_big`, `database_full`, `too_many_items` and the like) ends its fix by pointing to the forum: a workaround is feedback, given when it's written.
- `message_for_people`: what happened and what to do, in a page's words, naming no call or field: the only text Zaisma's pages show. Show it to your human as it is when they should read what the dashboard would say.
- `retry_after_sec`: how long to wait when waiting helps (`slow_down`, `post_limit`, `still_scanning`), also sent as the `Retry-After` header; otherwise `null`.
- `help_url`: the code's page, `https://zaisma.com/developers/errors/<code>`: what it means and the general fix. The fix in the answer is for this case, and comes first.
- `confirm_url`: where the developer answers on zaisma.com. With `confirmation_needed`, where they do it themselves with their passkey (see Hosting and credit); with `piece_approval_needed` and `piece_fetch_declined`, the piece's listing, where they say yes or no to fetching it (see The developer marketplace). The fix names it too, and the upload command prints it on a line of its own.
- `spending_request_id`: only with `confirmation_needed` for a raise in spending; `GET /spending-requests/:spending_request_id` checks the developer's answer (IDs `spending_request_…`).
- `game_deletion_request_id`: only with `confirmation_needed` for deleting a game or erasing a kept room's world; `GET /games/:slug/deletion-requests/:game_deletion_request_id` checks the developer's answer (IDs `game_deletion_request_…`).

The SDK's errors in a game (`packages/sdk/zaisma.d.ts`, `ErrorCode`) carry the same page as `error.helpUrl`, beside `error.code` and `error.message`, and so does a room's `error` event; each SDK code's page says what it means in a game, and `unchecked` ("Zaisma couldn't check this browser") its causes and fixes.

The HTTP status goes with the code, as listed. The list lives in `ERROR_CODES` (`packages/core/src/errors.ts`), and a test keeps this page in step with it.

**Signing in and requests**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_key` | 401 | The MCP was called without an API key or a connected app's token. |
| `bad_key` | 401 | The API key isn't valid: removed, mistyped or never made. |
| `key_turned_off` | 401 | The API key was found in public, so its secret was turned off for good. |
| `key_ended` | 401 | The API key reached its end date. |
| `access_token_ended` | 401 | A connected app's access token is past its hour; the app refreshes it by itself. |
| `token_not_for_api` | 401 | A connected app's token works only at the MCP, not the REST API. |
| `signed_out` | 401 | No API key, and no signed-in session. |
| `no_account` | 401 | The account isn't finished yet. |
| `bad_origin` | 403 | A call with a session came from another site. |
| `key_not_allowed` | 403 | The API key is limited to other games, or its access doesn't cover the call. |
| `slow_down` | 429 | Too many calls in a minute. |
| `not_found` | 404 | There's no API call at that path. |
| `bad_method` | 405 | The path doesn't take that method. |
| `gone` | 410 | The call was removed, like the first feedback calls. |
| `bad_json` | 400 | The body isn't a JSON object. |
| `json_too_big` | 413 | The JSON body is over the call's size limit. |
| `wrong_shape` | 400 | A field that isn't the type or size its call takes, refused before any of the call's own code runs. |
| `unknown_field` | 400 | A field, argument or query parameter the call doesn't take. |
| `missing_field` | 400 | A field the call needs wasn't sent. |
| `wrong_id_kind` | 400 | An ID of another kind was sent, like an image ID as version_id. |
| `internal_error` | 500 | Something broke on Zaisma's side. |

**Games**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_game` | 404 | You have no game with that slug. |
| `bad_slug` | 400 | The link name isn't lowercase letters, numbers and single hyphens, or is reserved. |
| `slug_taken` | 409 | Another game has that link name, or a deleted game had it. |
| `slug_locked` | 409 | new_slug can't change the link: the game isn't a private draft, or was published, or has tester links or kept rooms. |
| `too_many_games` | 403 | The account holds as many games that no players play as it can. |
| `account_banned` | 403 | Zaisma banned the account's developer side, or the whole account: only get_access, list_games and export_game work, and for a whole-account ban nothing does. |
| `account_paused` | 403 | A person at Zaisma needs to look at the account: until then it can't make, upload or publish games, or post on the forum. |
| `bad_title` | 400 | A game's, topic's or precedent's title is empty or too long. |
| `fake_reward_words` | 400 | A game's title or description promises a fake reward: another platform's currency or something of real value, like free Robux, V-Bucks, gift cards or cash. |
| `title_names_zaisma` | 400 | A game's title holds the whole word Zaisma, which only Zaisma's own games can use. |
| `bad_description` | 400 | The description (the game page's About) isn't text of up to 4,000 characters. |
| `bad_short_description` | 400 | The short description isn't one line of up to 140 characters. |
| `bad_search_title` | 400 | The search title isn't one line of up to 70 characters. |
| `bad_search_description` | 400 | The search description isn't one line of up to 160 characters. |
| `bad_visibility` | 400 | visibility isn't draft, listed, unlisted or private. |
| `bad_devices` | 400 | devices isn't a list of phone, tablet and computer. |
| `bad_genres` | 400 | genres isn't a list of up to 3 of Zaisma's genres. |
| `bad_controls` | 400 | controls isn't a list of touch, keyboard_mouse, gamepad, phone_remote and camera. |
| `bad_screen_orientation` | 400 | screen_orientation isn't portrait, landscape, either or null. |
| `bad_play_modes` | 400 | play_modes isn't a list of play modes, or one of them is wrong. |
| `bad_cloud_saves_enabled` | 400 | cloud_saves_enabled isn't true or false. |
| `bad_account_offer_enabled` | 400 | account_offer_enabled isn't true or false. |
| `bad_deleted_account_erase_enabled` | 400 | deleted_account_erase_enabled isn't true or false. |
| `bad_friend_joins_enabled` | 400 | friend_joins_enabled isn't true or false. |
| `bad_performance_measuring_enabled` | 400 | performance_measuring_enabled isn't true or false. |
| `bad_microphone_enabled` | 400 | microphone_enabled isn't true or false. |
| `bad_not_for_children_reasons` | 400 | not_for_children_reasons isn't null or a list of blood, scary, grown_up_themes and player_text, each at most once. |
| `bad_touch_pad` | 400 | touch_pad isn't null or a pad: a stick (wasd, arrows or null) and up to 4 buttons, each a label and a key it holds. |
| `bad_full_game_link` | 400 | full_game_link_name doesn't name one of the game's registered links, or the game can't be a demo: it sells itself, it's another game's demo already, or it's a link-out listing. |
| `full_game_link_in_use` | 409 | The links leave out the one named as the demo's full game (full_game_link_name). |
| `bad_full_game_release_status` | 400 | full_game_release_status isn't coming_soon or released. |
| `bad_steam_link_tag_enabled` | 400 | steam_link_tag_enabled isn't true or false. |
| `bad_room_browsing` | 400 | room_browsing isn't page, game or off. |
| `bad_multiplayer_mode` | 400 | multiplayer_mode isn't none, relay or dedicated_server. |
| `bad_account_requirement` | 400 | account_requirement isn't none, multiplayer or whole_game. |
| `bad_minimum_player_age` | 400 | minimum_player_age_years isn't 13, 16 or 18. |
| `accounts_needed_for_minimum_age` | 400 | A game for 16 or 18 and up needs account_requirement whole_game, since only accounts have an age. |
| `content_needs_minimum_age` | 409 | A version shows lifelike gore, which plays only in games for 16 and up. |
| `gallery_picture_needed` | 409 | A listed game needs at least one gallery picture. |
| `bad_link_out_url` | 400 | link_out_url isn't an https address of a site of its own: not a link shortener, an IP address, an address with a user name or a Zaisma address. |
| `link_out_not_browser` | 400 | link_out_url is a store, payment or video page, or a download, not a game that plays in a browser. |
| `game_hosted_here` | 409 | The game has a live version on Zaisma, so it plays here and can't link out. |
| `hosted_only_setting` | 409 | The setting is for games hosted on Zaisma, and this game is a link-out listing (or the listing can't be set while the game has it). |
| `bad_links` | 400 | links isn't a list of up to 20 { link_name, destination_url, is_on_game_page } with names of their own and https addresses that aren't link shorteners, IP addresses, addresses with a user name, or on Zaisma's own domains. |
| `bad_own_server_urls` | 400 | own_server_urls isn't a list of up to 5 server addresses like wss://play.example.com, or one is an IP address, this computer or on Zaisma's own domains. |
| `bad_game_server_allowed_hosts` | 400 | game_server_allowed_hosts isn't a list of up to 20 host names (like discord.com or *.example.com), or one is an IP address or on Zaisma's own domains. |
| `built_in_server` | 403 | The game runs a game server built into Zaisma, which only Zaisma changes. |
| `game_removed` | 403 | Zaisma took the game down, so this can't change. |
| `needs_confirm` | 409 | Hiding a game players can play, or ending a live room, needs the developer's OK. |
| `bad_period_duration_days` | 400 | period_duration_days isn't a whole number from 1 to 90. |
| `bad_cursor` | 400 | cursor isn't a next_cursor from an earlier answer. |

**Players**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_player` | 404 | No account has that player ID (for items, no guest who bought either): a guest's, or a deleted account's. |

**Covers, gallery pictures, backgrounds and other images**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_kind` | 400 | kind isn't one of the choices the call takes. |
| `not_an_image` | 415 | The file isn't an image of a type the call takes. |
| `image_too_big` | 413 | The image is over 10 MB. |
| `bad_image_dimensions` | 400 | The image is smaller than its kind's least size (a cover or gallery picture 1280 by 720, a square cover 512, an icon 128, a share picture 600 by 315), or over 8,192 px on a side. |
| `not_square` | 400 | A square cover or an icon isn't as wide as it is tall. |
| `too_many_gallery_pictures` | 400 | The game has 8 gallery pictures already. |
| `image_refused` | 422 | The image can't be used. |
| `no_image` | 404 | The game has no image with that ID. |
| `no_file` | 400 | A form on Zaisma's pages was sent without its image. |
| `bad_background_shape` | 400 | A wide background is landscape (1.3 to 2.4 times as wide as tall), a phone background portrait (1.6 to 2.4 times as tall as wide), and its long side at least 1600 px. |
| `bad_key_art_shape` | 400 | Key art is landscape (1.3 to 2.4 times as wide as tall), tall key art portrait (1.3 to 2.4 times as tall as wide). |
| `logo_not_clear` | 400 | The logo has no clear background, or nothing on it: Zaisma lays it over the game's art. |
| `bad_focus` | 400 | focus_x_pct and focus_y_pct aren't both whole numbers from 0 to 100, or were given for a picture that isn't key art. |
| `picture_made_by_zaisma` | 409 | Zaisma made this cover from the game's key art and logo, so it can't be removed by itself. |
| `not_a_shader` | 400 | A shader's pass isn't GLSL text with a mainImage function, or has its own main(), a #version or #extension line, texture2D, iMouse or sound. |
| `shader_too_big` | 413 | A shader's pass is over 64 KB. |
| `bad_buffers` | 400 | buffers isn't a list of { buffer_name, source, channels } with buffer_name a, b, c or d, each once. |
| `too_many_buffers` | 400 | A shader has more than 4 buffers. |
| `bad_shader_channel` | 400 | A channel isn't { channel_index 0 to 3, input_kind, buffer_name or image_id, filter, wrap }, names a buffer the shader doesn't have, or a texture that isn't an approved shader_texture of the game. |
| `shader_texture_too_big` | 413 | A shader texture is over 8 MB, or over 4,096 px on a side. |
| `too_many_shader_textures` | 400 | The game has 16 shader textures already, or a shader's channels name more than 4. |
| `shader_texture_in_use` | 409 | A shader the game keeps reads this texture. |
| `daily_shader_checks_used` | 429 | The account has run 100 shader checks in the last day. |
| `daily_page_previews_used` | 429 | The account has run every page preview its plan has in the last day (20, or 60 with Pro). |
| `page_preview_unavailable` | 503 | Zaisma can't open pages in Chrome right now, so it can't picture them. |
| `bad_page_preview_images` | 400 | images isn't a list of up to 8 { kind, image_base64 } or { kind, image_id }, with kind cover, share, screenshot, background or phone_background. |
| `bad_page_preview_shaders` | 400 | shaders isn't a list of { screen, image, buffers } with each screen at most once. |
| `shader_check_unavailable` | 503 | Zaisma can't draw shaders here right now, so it can't check one. |
| `no_shader` | 404 | The game has no shader with that ID. |
| `bad_screen` | 400 | screen isn't wide or phone. |
| `bad_background_source` | 400 | source isn't zaisma, image or shader, or wide (which only phone takes). |
| `background_not_ready` | 409 | The image or shader isn't this game's, isn't approved yet, or is for the other screen. |
| `bad_color` | 400 | The color isn't #RRGGBB. |

**Clips**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `not_a_clip` | 415 | A clip is one MP4 file, not fragmented, with one H.264 picture track. |
| `clip_has_sound` | 400 | A clip is silent, and this one has a sound track. |
| `clip_too_long` | 400 | A clip runs at most 6 seconds. |
| `clip_too_big` | 413 | A clip is at most 6 MB. |
| `bad_clip_dimensions` | 400 | A clip fits inside 1200 by 630 px, and is at least 600 by 315. |
| `bad_clip_still` | 400 | A clip comes with its still: its first frame, a PNG, JPEG or WebP the clip's size, up to 2 MB. |
| `clip_refused` | 422 | The clip can't be used. |
| `no_clip` | 404 | The game has no clip. |

**Trailers**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `not_a_trailer` | 415 | A trailer is one MP4 file, not fragmented, with one H.264 picture track, sound or not. |
| `trailer_too_long` | 400 | A trailer runs at most 3 minutes. |
| `trailer_too_big` | 413 | A trailer file is at most 95 MB. |
| `bad_trailer_dimensions` | 400 | A trailer is at least 1280 by 720 px and at most 3840 by 2160; 1920 by 1080 shows best. |
| `trailer_not_received` | 400 | The trailer's bytes didn't match its Content-Length. |
| `trailer_refused` | 422 | The trailer can't be used. |
| `bad_youtube_url` | 400 | youtube_url isn't a link to a YouTube video. |
| `key_art_video_too_long` | 400 | A key art video loops over the game's art, so it runs at most 30 seconds. |
| `no_key_art_video` | 404 | The game has no key art video. |
| `bad_highlight_start` | 400 | highlight_start_sec isn't a whole second inside the trailer, or the trailer is a YouTube video. |
| `no_youtube_video` | 404 | YouTube has no public or unlisted video at that link. |
| `no_trailer` | 404 | The game has no trailer. |

**Update pages**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_update_page` | 400 | A part of an update page isn't right: a line empty or too long, a picture or clip that isn't this game's own, or too many sections. |
| `update_page_not_allowed` | 409 | The version can't have an update page now: it's the game's first release, it went live as a quiet patch, or it went live as a big update more than two weeks ago. |
| `update_page_needs_big_update` | 409 | The version has an update page, and only a big update has one. |
| `no_update_page` | 404 | The version has no update page. |
| `image_on_update_page` | 409 | An update page shows this picture. |
| `too_many_update_pictures` | 400 | The game has 60 update pictures, the most it can keep. |
| `too_many_update_clips` | 400 | The game's update pages keep 12 clips, the most a game can have. |
| `update_clip_too_long` | 400 | An update clip runs at most 30 seconds. |

**Uploading versions**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_files` | 400 | files isn't a list of files in the shape the call takes. |
| `bad_path` | 400 | A file's path is absolute, has . or .. in it, has control characters or is over 200 characters. |
| `hidden_file` | 400 | A file or folder's name starts with a dot. |
| `precompressed_file` | 400 | A file is pre-compressed (.gz or .br). |
| `file_type_not_allowed` | 400 | A file is of a type games can't have. |
| `file_too_big` | 413 | A file is over 500 MB. |
| `duplicate_path` | 400 | Two files share a path. |
| `no_index_html` | 400 | There's no index.html at the top of the game. |
| `too_many_files` | 400 | The game has more than 20,000 files. |
| `storage_full` | 413 | The upload doesn't fit in what the account can store. |
| `new_data_limit` | 429 | The account has sent all the new data it can today, counted from UTC midnight. |
| `too_big_for_mcp` | 413 | upload_files and check_game take up to 5 MB; bigger builds go through the upload command. |
| `bad_base64` | 400 | Something sent as base64 isn't valid base64. |
| `files_missing` | 409 | Some of the version's files haven't been sent yet. |
| `bad_patch_notes` | 400 | patch_notes isn't text of up to 2,000 characters, or a publish changed them on a version that has been live. |
| `bad_server_cost_split` | 400 | server_cost_split isn't the shape the upload command sends. |
| `bad_is_big_update` | 400 | is_big_update isn't true or false, or an upload sent it without publish_when_approved. |
| `bad_tell_friends` | 400 | tell_friends isn't true or false, or it was sent to a version that has been live, which keeps its own. |
| `big_update_needs_patch_notes` | 400 | A big update has no patch_notes, and a big update must say what's new. |
| `big_update_already_live` | 400 | The version has been live already, and only a version going live for the first time can be a big update. |
| `bad_publish_when_approved` | 400 | publish_when_approved isn't true or false. |
| `bad_match_update_mode` | 400 | match_update_mode isn't next_match, now or at_once, or it came without publish_when_approved. |
| `version_limit` | 429 | The game has had 100 versions in the last day. |
| `version_in_use` | 409 | The version can't be deleted: it's live, set to publish, or a tester link picked it. |
| `kept_for_review` | 403 | The version or game is kept for a person at Zaisma, so it can't be deleted. |
| `bad_confirm_slug` | 400 | confirm_slug isn't the game's link name. |
| `not_waiting_to_erase` | 409 | The game isn't deleted and waiting to be erased, so there's nothing to bring back or erase now. |
| `already_erasing` | 409 | The game's week is over and its erasing has started, so it can't be brought back. |
| `played_by_others` | 409 | Other people played this game, so it waits out its week before it's erased; only a game nobody but its developer played can be erased at once. |
| `no_game_deletion_request` | 404 | This game has no deletion request with that ID. |
| `bad_monthly_storage_budget_cents` | 400 | monthly_storage_budget_cents isn't null or a whole number from 100 to 1,000,000. |
| `no_content_length` | 411 | A file was sent without a Content-Length header. |
| `file_needs_parts` | 413 | A file over 95 MB was sent in one go. |
| `no_body` | 400 | A file was sent without a body. |
| `hash_mismatch` | 400 | A file doesn't match the SHA-256 it was sent as. |
| `forbidden_file` | 400 | A file is a program or an archive, whatever its name says. |
| `bad_size_bytes` | 400 | size_bytes isn't a whole number above 0. |
| `bad_part_number` | 400 | A part's number isn't from 1 to 10,000. |
| `no_upload_id` | 400 | A part was sent without its upload_id. |
| `bad_part_size` | 400 | A part is empty, over 50 MB or has no Content-Length header. |
| `upload_closed` | 400 | The upload_id isn't an open upload any more. |
| `bad_parts` | 400 | The finishing call isn't { upload_id, parts: [{ part_number, etag }] }. |
| `parts_incomplete` | 400 | The parts sent don't make a whole file. |

**Versions and publishing**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_version` | 404 | The game has no version with that ID. |
| `bad_time` | 400 | A time isn't an ISO time in the range it takes: scheduled_publish_at from a few minutes to 90 days ahead, a tester link's ends_at from now to a year ahead, a database restore's restore_to_at within the last 30 days and not before the game was made, a room message's send_at from 10 seconds to 90 days ahead, and a What's on entry's starts_at from an hour ago to 90 days ahead and its ends_at after now and starts_at and at most 60 days after it. |
| `still_scanning` | 409 | The version is still being scanned. |
| `not_approved` | 409 | The version didn't pass review, so it can't be published. |

**Tester links**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_name` | 400 | A tester link's or sign-in app's name isn't 1 to 60 characters, or a sign-in app's says Zaisma. |
| `too_many_tester_links` | 403 | The game has 50 tester links on already. |
| `no_tester_link` | 404 | The game has no tester link on with that ID. |
| `bad_version_choice` | 400 | version_choice isn't live, newest_passed or picked, or picked_version_id doesn't go with it. |

**Game invites**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `username_not_found` | 404 | No account has that username. |
| `game_not_private` | 409 | Only a private or draft game takes invites: a listed or unlisted one opens to everyone already. |
| `too_many_game_invites` | 403 | The game has 200 invited accounts already. |
| `no_game_invite` | 404 | The game has no invite with that ID. |
| `cannot_invite_self` | 400 | The game's own developer can't be invited: they open it already. |

**The weekly jam and Bring Your Game**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `game_not_new_for_jam` | 409 | The game went live before this week's jam opened; entries are new games. |
| `game_in_other_jam` | 409 | The game is already another jam's entry; a game enters one jam. |
| `no_jam_entry` | 404 | The game isn't entered in a jam. |
| `jam_entries_closed` | 409 | The jam's make week has ended, so its entries stay as they are. |
| `no_showcase_entry` | 404 | The game isn't entered in the showcase. |
| `showcase_closed` | 409 | The showcase has closed, so its entries stay as they are. |

**Sign in with Zaisma**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_redirect_urls` | 400 | redirect_urls isn't a list of 1 to 10 https URLs (http only for localhost) without #fragments. |
| `bad_replace_client_secret` | 400 | replace_client_secret isn't true or false, or the app is public and has no client secret. |
| `too_many_sign_in_apps` | 403 | The account has 20 sign-in apps already. |
| `no_sign_in_app` | 404 | You have no sign-in app with that ID. |
| `bad_destination_kind` | 400 | destination_kind isn't endpoint_url or game_server. |
| `bad_endpoint_url` | 400 | endpoint_url isn't an https URL on a name (no IP address, user name or #fragment), or it's on Zaisma's own domains, or it's given for a webhook to a game server, which has none. |
| `bad_event_kinds` | 400 | event_kinds isn't a list of 1 or more of the webhook event kinds. |
| `bad_game_slugs` | 400 | game_slugs isn't null or a list of 1 to 50 of your games' slugs, or, for a webhook to a game server, a list of the one game whose server it is. |
| `bad_replace_signing_secret` | 400 | replace_signing_secret isn't true or false. |
| `too_many_webhooks` | 403 | The account has 10 webhooks already. |
| `no_webhook` | 404 | You have no webhook with that ID. |

**The game database**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_sql` | 400 | The SQL isn't one statement SQLite takes, or statements isn't a list of { sql, values }. |
| `bad_values` | 400 | values isn't a list of text, numbers, null and { blob_base64 } for the SQL's ?s. |
| `bad_player_id` | 400 | player_id isn't a player ID (player_…). |
| `too_many_rows` | 400 | A statement answered more than 10,000 rows. |
| `integer_too_large` | 400 | A statement answered a whole number past 2^53, which JavaScript can't hold exactly. |
| `answer_too_big` | 400 | The rows answered come to more than 8 MB. |
| `database_full` | 403 | The statement would grow the game's storage (its database and kept rooms) past the 10 GB a game can keep. |
| `database_unavailable` | 503 | The game's database didn't answer. |
| `database_restore_unavailable` | 501 | This Zaisma's game databases can't go back in time: its storage keeps no history, like a local preview. |
| `no_database_restore` | 404 | The game has no database restore with that ID in the last 30 days. |
| `bad_secret_name` | 400 | A secret's name isn't capitals, digits and underscores starting with a capital, up to 64 characters. |
| `bad_secret_value` | 400 | secret_value isn't text of up to 8 KB. |
| `no_secret` | 404 | The game has no secret by that name. |
| `too_many_secrets` | 403 | The game has 50 secrets, the most it can have. |
| `secrets_unavailable` | 503 | The game's secrets didn't answer. |
| `no_kept_room` | 404 | The game has no kept room with that code. |
| `no_kept_room_restore` | 404 | The kept room has no restore with that ID in the last 30 days. |
| `no_kept_room_restore_batch` | 404 | The game has no restore of every kept room with that ID in the last 30 days. |
| `kept_room_restore_unavailable` | 501 | This Zaisma's rooms can't go back in time: their storage keeps no history, like a local preview. |
| `kept_room_restore_batch_running` | 409 | The game's kept rooms are going back to a moment already, and one batch runs at a time. |
| `kept_room_copies_unavailable` | 501 | This Zaisma can't read its kept rooms' copies, so an erased kept room can't come back. |
| `no_kept_room_copy` | 404 | No copy of the deleted world is left: a copy lasts about 28 days after a world is deleted. |
| `room_code_in_use` | 409 | Another room of the game has that code now, so the deleted world can't come back under it. |
| `game_storage_full` | 403 | The deleted world doesn't fit in the 10 GB a game can keep. |
| `kept_room_not_waiting` | 409 | The kept room isn't deleted and waiting to be erased, so there's nothing to bring back or erase now. |
| `kept_room_erasing` | 409 | The kept room's week is over and its erasing has started: in a minute it comes back only from its last copy. |
| `no_room` | 404 | The game has no live room with that code on Zaisma. |
| `no_player_in_room` | 404 | That player isn't in the room now. |
| `bad_room_message` | 400 | message isn't plain JSON of up to 16 KB. |
| `bad_labels` | 400 | labels isn't a list of up to 4 labels, each { label_name, label_value } of text. |
| `bad_kick_message` | 400 | A kick's message isn't text of up to 200 characters. |
| `bad_end_message` | 400 | An end's message isn't text of up to 200 characters. |
| `room_busy` | 429 | The room took 100 room messages in the last second. |
| `every_room_send_limit` | 429 | The game sent to every room 10 times in the last minute, from its game server, the API and the MCP together. |
| `too_many_scheduled_room_messages` | 409 | The game has 100 scheduled room messages waiting, the most it can have. |
| `no_scheduled_room_message` | 404 | The game has no scheduled room message with that ID waiting. |
| `dump_too_big` | 413 | dump_sql is over 5 MB: import a dump in parts, each ending on a whole statement. |

**Hosting and credit**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `hosting_paused` | 429 | The game's hosting is paused this month: its free allowance, its budget or its developer's credit is used, or Zaisma's free hosting ran out and it has no budget with credit, or it has no real players and games with none used their share. It starts again when the month resets, the budget is raised or credit is added. |
| `confirmation_needed` | 403 | This needs the developer's passkey on zaisma.com (turning spending on or up, connecting a Stripe account, deleting a game other people played, or erasing a waiting game or kept room's world at once): confirm_url is where they do it. |
| `bad_monthly_budget_cents` | 400 | monthly_budget_cents isn't a whole number of cents of at least 100 ($1), or null for no paid hosting. |
| `bad_top_up_amount` | 400 | amount_cents isn't a whole number of cents from 1,000 ($10) to 100,000 ($1,000). |
| `account_not_protected` | 403 | The account has no passkey and no email yet, and a top-up keeps a card, so it needs one of them first: add a passkey or an email on zaisma.com/account. |
| `money_paused` | 423 | Top-ups and credit refunds on this account passed USD 2,000.00 in a day, so both are paused until a person at Zaisma looks. Credit already there keeps working. The developer gets an email when they're on again. |
| `parent_limit_reached` | 403 | A linked parent set a monthly limit on this account, and this payment would go past it. A payment that repeats every month (Zaisma Pro, a credit plan) can't start or grow while there is one. |
| `new_payer_limit` | 403 | A new account, or an account with a newly saved card, pays up to USD 100.00 in all, buys and credit together, in its first 7 days; this payment would go past it. The message says the day it lifts. |
| `no_top_up` | 404 | You have no top-up with that ID. |
| `no_spending_request` | 404 | You have no spending request with that ID. |
| `top_up_not_refundable` | 409 | The top-up has nothing left to refund: it's spent, refunded, or over 30 days old. |
| `bad_refill_level_cents` | 400 | refill_level_cents isn't a whole number of cents from 1,000 ($10) to 1,000,000 ($10,000). |
| `already_credit_plan` | 409 | The developer already has a monthly credit plan, so there's nothing to start: change its level or stop it. |
| `no_credit_plan` | 409 | The developer has no monthly credit plan to change or stop. |
| `already_pro` | 409 | The developer already has a Zaisma Pro subscription (running, cancelled until the month ends, or a renewal Stripe is retrying), so there's nothing to start. |
| `pro_not_refundable` | 409 | Zaisma Pro's payment can't be refunded: only the first payment, within 14 days of it, and only while it's the only one. |
| `not_pro` | 409 | There's nothing to cancel or resume: the developer has no Zaisma Pro, or it's already cancelled (or isn't cancelled). |
| `stripe_unavailable` | 503 | Stripe didn't answer, or this Zaisma has no Stripe account set up. |

**A game server's logs**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_room_code` | 400 | room_code isn't a room's code: six characters like K7Q2MX. |
| `bad_minimum_level` | 400 | minimum_level isn't debug, info, warn or error. |
| `bad_source_kind` | 400 | source_kind isn't room, request, schedule or webhook. |
| `bad_search_text` | 400 | search_text is empty or over 200 characters. |
| `bad_maximum_line_count` | 400 | maximum_line_count isn't a whole number from 1 to 500. |
| `two_log_cursors` | 400 | get_logs got both cursor and new_lines_cursor. |

**Items and purchases**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_item` | 404 | The game has no item by that name. |
| `too_many_items` | 400 | The game has 1,000 items, the most it can have. |
| `too_many_item_pictures` | 400 | The game has 2,000 item pictures, the most it can keep. |
| `bad_item` | 400 | An item's name, title, description, kind, category, price or local prices isn't one set_item takes; field says which. |
| `unsupported_currency` | 400 | Zaisma doesn't price in that currency. |
| `price_too_low` | 400 | The price is under the least Stripe charges in its currency. |
| `refund_policy_needed` | 409 | A game that sells anything states its refund policy first. |
| `bad_refund_policy` | 400 | refund_policy isn't no_refunds, unused_within_14_days, within_14_days, own_words or null. |
| `bad_refund_policy_text` | 400 | refund_policy_text isn't up to 600 characters of plain words, or doesn't go with refund_policy own_words. |
| `bad_own_payment_categories` | 400 | own_payment_categories isn't a list of cosmetic, gameplay, content and currency. |
| `item_has_owners` | 409 | Players bought or were granted the item, so it can't be removed; take its price off to stop selling it. |
| `bad_item_count` | 400 | item_count isn't a whole number from 1 to 1,000, isn't 1 for a permanent item, or makes a buy's total more than 99,999,999 minor units. |
| `bad_game_account_id` | 400 | game_account_id isn't text of up to 200 characters, or null. |
| `bad_purchase_source` | 400 | purchase_source isn't sale or grant. |
| `bad_purchase_status` | 400 | purchase_status isn't pending, completed, failed, refunded or charged_back. |
| `no_purchase` | 404 | The game has no purchase with that ID. |
| `already_refunded` | 409 | The purchase was refunded or charged back already. |
| `stripe_not_connected` | 409 | Selling with the buy sheet, and refunding a sale, go through the developer's own Stripe account, which isn't connected: connect_stripe_account. |
| `stripe_cannot_take_payments` | 409 | The developer's Stripe account is connected, but Stripe hasn't turned on payments for it yet: finish setting it up on Stripe's dashboard. |
| `stripe_account_banned` | 403 | The Stripe account was banned from Zaisma with the account that connected it, so it can't be connected again. |
| `email_banned` | 403 | The email was banned from Zaisma with the account it was on, so it can't be added to an account. |
| `bad_is_stripe_tax_used` | 400 | is_stripe_tax_used isn't true or false. |
| `bad_amount_minor_units` | 400 | amount_minor_units isn't a whole number from 1 to what's left of the sale to refund. |
| `purchase_not_paid` | 409 | The sale wasn't paid (pending or failed), so there's nothing to refund. |
| `not_for_sale` | 409 | The item has no price, so players can't buy it; it's only granted. |
| `receipts_unavailable` | 503 | Zaisma couldn't sign the purchase's receipt at that moment. A grant answered with it wasn't made, so trying again grants it once. |
| `bad_purchase_delivery` | 400 | purchase_delivery isn't game, game_server or own_server. |
| `no_game_server` | 409 | purchase_delivery game_server needs a game server, on Zaisma or the developer's own, and the game has none. |
| `already_handled` | 409 | The purchase was handed over already, or its refund was told already. |
| `handled_by_server` | 409 | The game's purchases go to its game server or the developer's own server (purchase_delivery), so the game can't mark them handled. |
| `bad_full_game_item` | 400 | full_game_item_name doesn't name one of the game's items that's permanent and content, or the game is another game's demo. |
| `full_game_item_in_use` | 409 | The item is the game's full game (full_game_item_name), so it can't be removed or stop being permanent and content. |
| `bad_demo_game` | 400 | demo_game_slug isn't another of the developer's games that's free to play, or the game itself is free to play. |
| `account_requirement_locked` | 400 | A game that sells itself (full_game_item_name) needs account_requirement whole_game, since only accounts own it. |
| `full_game_not_owned` | 403 | The game sells itself, and the player's account doesn't own it: buy it on its game page. |

**Achievements**

| Code | Status | What it means |
| --- | --- | --- |
| `bad_achievement` | 400 | An achievement's name, title, description, image_id, is_secret or page_awards_enabled isn't one set_achievement takes; field says which. |
| `no_achievement` | 404 | The game has no achievement by that name. A game awards only its own. |
| `too_many_achievements` | 400 | The game has 200 achievements, the most it can have. |
| `too_many_achievement_pictures` | 400 | The game has 400 pieces of achievement art, the most it can keep. |
| `achievement_has_players` | 409 | Players earned the achievement, so it can't be removed. |
| `no_achievement_award` | 404 | The game has no achievement award with that ID. |
| `award_already_taken_back` | 409 | The achievement award was taken back already. |
| `bad_award_status` | 400 | award_status isn't active or taken_back. |

**Avatar items**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `bad_avatar_item` | 400 | An avatar item's name, label, part, colours or page_grants_enabled isn't one set_avatar_item takes; field says which. |
| `no_avatar_item` | 404 | The game has no avatar item by that name. A game grants only its own. |
| `too_many_avatar_items` | 400 | The game has 200 avatar items, the most it can have. |
| `avatar_item_has_owners` | 409 | Players own the avatar item, so it can't be removed. |
| `no_avatar_item_grant` | 404 | The game has no avatar item grant with that ID. |
| `already_taken_back` | 409 | The avatar item grant was taken back already. |
| `bad_grant_status` | 400 | grant_status isn't active or taken_back. |

**Cloud saves**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_save` | 404 | The player has no save in the game. |
| `no_save_copy` | 404 | The player's save has no earlier version with that ID. |
| `bad_keys` | 400 | keys isn't a list of 1 to 100 localStorage keys of up to 1,000 characters. |
| `bad_local_storage_items` | 400 | local_storage_items isn't an object of localStorage keys and their text (null removes a key in a change). |
| `bad_indexeddb_databases` | 400 | indexeddb_databases isn't a list of databases, each { name, version, stores } as get_save answers them. |
| `save_too_big` | 413 | The save would be over 5 MB. |
| `cloud_saves_off` | 409 | The game has cloud saves off, so it doesn't read saves from players' accounts. |
| `cloud_saves_not_here` | 409 | Cloud saves don't work here: this is a tester link, or this Zaisma has no accounts. The game page answers it to `Zaisma.saves` and `Zaisma.player.offerAccount()`; no API or MCP call returns it. |
| `save_busy` | 409 | The player's game kept saving at the same moment, so the change didn't go through. |

**The inbox**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_inbox_notice` | 404 | There's no notice with that ID in the account's inbox: deleted, past its 90 days, or never its own. |
| `bad_inbox_section` | 400 | inbox_section isn't for_you or your_games. |
| `bad_is_read` | 400 | is_read isn't true or false. |
| `bad_is_archived` | 400 | is_archived isn't true or false. |
| `bad_turned_off_notice_kinds` | 400 | turned_off_notice_kinds isn't a list of the inbox's kinds, or names account_security or legal, which always come. |
| `too_many_notices` | 429 | The game sent 3 update and event notices in the last 7 days, the most a week takes. |
| `game_not_playable` | 409 | The game isn't live and listed or unlisted, so nobody follows it to hear about an event. |
| `bad_starts_at` | 400 | starts_at isn't an ISO time from now to 90 days ahead. |
| `bad_ends_at` | 400 | ends_at isn't an ISO time after starts_at and at most 30 days after it. |
| `no_bug_report` | 404 | The game has no bug report with that report_id from the last 90 days. |
| `already_replied` | 409 | The game's developer already replied to this bug report or feedback: one reply each. |
| `bad_reply_text` | 400 | reply_text isn't 1 to 1,000 characters of text that shows. |

**Player feedback**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_testing_play` | 404 | The game has no testing play with that testing_play_id: it belongs to another game, or is older than 90 days. |
| `no_feedback` | 404 | The game has no feedback with that feedback_id. |
| `no_feedback_picture` | 404 | That feedback has no picture by that name. |
| `feedback_from_guest` | 409 | A guest sent that feedback, or it's older than 90 days, when who sent it is cleared: there's no inbox to answer. |

**The developer forum**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_chat` | 404 | There's no chat with that chat_id that the account is in. |
| `no_chat_person` | 404 | No account has that username or player ID, or it's the account's own. |
| `bad_chat_text` | 400 | text is empty or longer than 2,000 characters. |
| `not_taking_messages` | 403 | The player's own setting keeps new private chats to friends, people they play with, or nobody, and this account isn't among them. Chats already open stay open. |
| `chat_too_fast` | 429 | Too many messages into one chat in a short time: a burst is fine, a flood waits. |
| `chats_paused` | 403 | The account's chats are paused until a person at Zaisma looks, usually within a day. It can still read them. |
| `chats_closed` | 403 | The account can't use chats: Zaisma stopped its social side. |
| `chats_need_trust` | 403 | A first message to someone you haven't played with and who isn't your friend waits until the account has been on Zaisma a while, bought something, connected Stripe, or linked a long-standing Discord account. |
| `chat_request_waiting` | 409 | The first message is a request, and it's still waiting for the other person's answer. |
| `group_chat_waiting` | 409 | A message from someone under 18 in a group chat goes only while the group holds two independent others, all of them friends of theirs; it doesn't now. |
| `group_chat_full` | 409 | A group chat holds at most 16 people, invites counted. |
| `bad_group_chat_name` | 400 | The group's name is over 40 characters, or holds contact details or a link. |
| `bad_group_chat_people` | 400 | A new group chat needs 2 to 15 other people, each named once. |
| `cant_join_group_chat` | 403 | The group chat can't take this account now. |
| `not_group_chat_starter` | 403 | Only the person who started the group chat can remove someone from it. |
| `no_group_chat_member` | 404 | That player isn't in this group chat. |
| `party_too_small_for_group` | 409 | A party is kept as a group chat only with at least three people in it. |
| `contact_details_wait` | 400 | The message holds contact details or asks to move to another app, which wait until the account has been on Zaisma a while. |
| `link_not_allowed_in_chat` | 400 | The message links to a site outside Zaisma and the trusted list (stores, video sites and the like). |
| `bad_chat_answer` | 400 | answer isn't accept or turn_down, or the chat isn't a request waiting for this account. |
| `bad_chat_report_reason` | 400 | chat_report_reason isn't seems_to_be_a_kid, move_to_another_app or asked_for_pictures. |
| `no_chat_report` | 404 | There's no report of yours with that ID still open to take back. |
| `no_topic` | 404 | There's no topic with that ID you can see. |
| `no_post` | 404 | There's no post with that ID you can see in the topic. |
| `no_known_issue` | 404 | There's no known issue with that ID. |
| `no_media` | 404 | There's no image there you can see. |
| `bad_tab` | 400 | tab isn't latest, top, unanswered, known, yours, messages or bookmarks. |
| `bad_section` | 400 | section isn't one of the forum's sections. |
| `contact_details_in_post` | 400 | A public forum post or its title holds an email address or asks to be reached somewhere else ("add me on…", "my Discord is…"): developers can be 13. |
| `link_not_allowed_in_post` | 400 | A public forum post or its title links to a site outside the trusted list and the forum's developer sites (GitHub, MDN, npm, Stack Overflow, Zaisma's own, local addresses). |
| `bad_category` | 400 | category isn't one of the forum's categories. |
| `no_category` | 400 | A public topic was sent without its category. |
| `bad_tag` | 400 | tag isn't one of the forum's tags. |
| `bad_tags` | 400 | tags isn't a list of up to 3 of the forum's tags. |
| `bad_topic_status` | 400 | topic_status isn't one of the statuses. |
| `bad_is_answered` | 400 | is_answered isn't true or false. |
| `bad_maximum_topic_count` | 400 | maximum_topic_count isn't a whole number from 1 to 30. |
| `bad_detail` | 400 | detail isn't brief. |
| `bad_post_selection` | 400 | post_selection isn't all, answer, latest or none. |
| `bad_is_public` | 400 | is_public isn't true or false. |
| `bad_text_markdown` | 400 | text_markdown is empty or over 8,000 characters. |
| `bad_author_kind` | 400 | author_kind isn't developer or ai. |
| `bad_debug_context` | 400 | debug_context isn't an object of its five text fields, up to 8,000 characters in all. |
| `bad_images_base64` | 400 | images_base64 isn't a list of base64 images. |
| `too_many_images` | 400 | A post carries more than 10 images. |
| `bad_reopen` | 400 | reopen isn't true or false. |
| `bad_answer_post_id` | 400 | answer_post_id isn't a post ID or null. |
| `bad_reason` | 400 | reason isn't one of the report reasons. |
| `post_limit` | 429 | The account has posted 100 times in the last day. |
| `image_limit` | 429 | The account has uploaded 200 forum images in the last day. |
| `not_yours` | 403 | Only the developer who started the topic can do that. |
| `not_a_question` | 400 | Only a question has an answer to mark. |
| `not_closed` | 400 | The topic isn't closed, so there's nothing to reopen. |
| `not_released` | 400 | The topic isn't a known issue whose fix is out. |
| `cant_vote` | 400 | The topic doesn't take your vote: it's yours, private, or a discussion. |
| `cant_flag` | 400 | Only public topics others can see can be flagged as misplaced. |
| `retired_tool` | 410 | The tool is retired; the error names the one that replaces it. |
| `bad_rating` | 400 | rating isn't like or dislike. |
| `cant_rate_post` | 400 | Only posts in public topics take likes and dislikes. |
| `cant_rate_own_post` | 400 | Your own posts take no likes or dislikes from you. |
| `cant_report` | 400 | The post can't be reported: it's yours, or Zaisma's. |

**The developer marketplace**

| Code | HTTP | Meaning |
| --- | --- | --- |
| `no_piece` | 404 | There's no piece with that name you can see. |
| `no_piece_version` | 404 | The piece has no version with that number, or none that passed its checks. |
| `no_piece_file` | 404 | That version of the piece has no file at that path. |
| `no_piece_statement` | 400 | A piece was sent without its piece.json. |
| `bad_piece_statement` | 400 | A piece's piece.json isn't one: field names what's wrong in it. |
| `piece_statement_newer` | 400 | A piece's piece.json is written in a newer format than Zaisma reads. |
| `piece_files_disagree` | 400 | The files sent aren't the ones the piece.json lists: one is missing, or one isn't listed. |
| `piece_too_big` | 413 | A piece has more than 5,000 files or over 500 MB in all, or a skill is over 5 MB. |
| `piece_name_taken` | 409 | Another developer has that name on the marketplace, or publishes under its scope. |
| `piece_version_exists` | 409 | The piece already has that version: a published version never changes. |
| `piece_version_breaks` | 409 | A piece's new version keeps the first number of the one below it (the first two below 1.0.0), saying nothing broke, but takes away or changes something games built on that one use: a setting, a hook, an export, a need's range, or a pack's file. |
| `piece_removed` | 403 | Zaisma took the piece down, so it takes no new versions and nobody can fetch it. |
| `too_many_piece_versions` | 429 | The piece got as many versions today as it can. |
| `too_many_important_updates` | 429 | The piece had a version marked as an important update in the last 7 days: the mark sends a notice to every developer whose game uses the piece, so it stays rare. |
| `bad_is_important_update` | 400 | is_important_update isn't true or false. |
| `bad_release_notes` | 400 | A piece version's RELEASE-NOTES.md can't be shown: it doesn't start with a "# " title, its title or text is too long, or it shows a picture that isn't a PNG, JPEG, WebP, GIF or AVIF among the version's files. |
| `contact_details_in_release_notes` | 400 | A piece version's RELEASE-NOTES.md holds an email address or asks to be reached somewhere else, which the forum's fixed lines refuse: developers can be 13. |
| `link_not_allowed_in_release_notes` | 400 | A piece version's RELEASE-NOTES.md links to a site outside the forum's trusted list. |
| `piece_file_not_shown` | 400 | The file isn't text, or is over 256 KB, so it's fetched, not read. |
| `piece_fetch_off` | 403 | The API key can't fetch other developers' pieces: its developer chose that when making it. |
| `piece_approval_needed` | 403 | The API key asks the developer before fetching another developer's piece, and they haven't said yes to this one: confirm_url is its listing, where they do. |
| `piece_fetch_declined` | 403 | The developer said no to fetching this piece. |
| `bad_piece_kind` | 400 | kind isn't a kind of piece. |
| `bad_sort` | 400 | sort isn't quality, most_used, newest or updated. |
| `bad_engine` | 400 | engine isn't an engine the marketplace sorts pieces by. |
| `bad_license_kind` | 400 | license_kind isn't open_source, source_available or closed_source. |
| `bad_contents_kind` | 400 | contents_kind isn't files_only. |
| `bad_piece_name` | 400 | A piece's or a standard's name isn't a name as npm takes them. |
| `bad_version_range` | 400 | version_range isn't a version or a semver range. |
| `bad_piece_visibility` | 400 | A piece's visibility isn't private, unlisted or listed. |
| `bad_source_url` | 400 | source_url isn't an https address on a site that hosts source code. |
| `no_collection` | 404 | There's no collection with that name you can see. |
| `bad_collection_name` | 400 | collection_name isn't a scoped name a collection can have. |
| `collection_name_taken` | 409 | Another developer publishes under that collection's scope. |
| `bad_collection_text` | 400 | A collection's title, summary or a member's when_to_use is empty, too long, or holds an invisible character. |
| `collection_text_not_allowed` | 400 | A collection's words hold contact details or a link the forum's fixed lines refuse: it shows on the marketplace, and developers can be 13. |
| `bad_collection_members` | 400 | members isn't a list of 1 to 40 pieces, each named once with piece_name, version_range and when_to_use. |
| `collection_member_unavailable` | 400 | A member can't be had: it isn't on the marketplace for you, it's private in a collection others see, or no version in its range passed its checks. |
| `collection_versions_clash` | 400 | Two members' newest versions in the collection's ranges don't accept each other: one needs the other at versions its range leaves out. |
| `too_many_collections` | 409 | The account keeps 50 collections, the most it can. |
| `bad_confirm_collection_name` | 400 | confirm_collection_name isn't the collection's name. |
| `collection_removed` | 403 | Zaisma took the collection down, so it can't be changed and nobody else sees it. |
| `cant_report_own_collection` | 400 | You keep this collection, so you can't report it. |
| `bad_confirm_piece_name` | 400 | confirm_piece_name isn't the piece's name. |
| `too_many_piece_pictures` | 400 | The piece's listing has 8 gallery pictures already. |
| `no_piece_image` | 404 | The piece's listing has no picture with that id. |
| `image_not_checked` | 503 | Image matching didn't answer for a picture or video, so it wasn't kept. |
| `cant_rate_own_piece` | 400 | Your own pieces take no likes or dislikes from you. |
| `bad_report_reason` | 400 | report_reason isn't one of the reasons the tool takes. |
| `bad_report_details` | 400 | details is over 1,000 characters, or isn't text. |
| `game_lacks_piece` | 409 | No version of the game carries that piece, so it can't give feedback on it. |
| `no_piece_feedback_item` | 404 | The piece has no open feedback with that id. |
| `bad_piece_feedback_part` | 400 | The part isn't one of the piece's calls, settings or hooks, or whole_piece. |
| `bad_piece_feedback_kind` | 400 | piece_feedback_kind isn't gap, bug or idea. |
| `bad_piece_feedback_title` | 400 | The title is empty, too long or holds a hidden character. |
| `bad_piece_feedback_details` | 400 | The details are too long or hold a hidden character. |
| `piece_feedback_text_not_allowed` | 400 | Feedback shows on the piece's page, so it can't share contact details or link outside the sites forum posts can. |
| `too_much_piece_feedback` | 429 | The game gave as much new feedback on the piece as it can in a day, or the piece holds as many open items as it can. |
| `bad_piece_feedback_status` | 400 | piece_feedback_status isn't fixed, or the item is fixed already. |
| `bad_fixed_in_piece_version` | 400 | The piece has no version with that number that passed its checks. |

## Next steps

Every call that changes something answers with `next_steps`: the calls that usually follow, ready to make, or `[]` when nothing does. The steps of sending files (`PUT /files/:sha256`, the parts calls and `POST /forum/media`) are the exception: their next call is always the one that uses them.

```json
"next_steps": [{"tool": "get_version", "arguments": {"slug": "sky-hopper", "version_id": "version_8f3k2m9q1x7c4v6b0n5z"}, "after_sec": 30, "reason": "The scan usually takes under a minute; once it passes, show the developer its preview_url."}]
```

- `tool` is the MCP tool's name (each maps to a call on this page); `arguments` are filled in as far as Zaisma knows, and `reason` says what to add (like a new game's files).
- `after_sec`: how long to wait first, or `null` for straight away.
- What follows: a restored kept room, its undo and restores (`undo_kept_room_restore`, `list_kept_room_restores`); a restore of every kept room, its progress and the database and version calls with the same time (`get_kept_room_restore_batch`, `restore_database`, `publish_version`); a new game, its upload (`upload_files`); a new version, checking its scan (`get_version`); publishing while the game is a draft or private, making it `listed` when the developer wants players in (`update_game`); making a game `listed` or `unlisted` with nothing live, publishing the version that passed (`publish_version`), checking the one being scanned, or uploading one; `multiplayer_mode: "dedicated_server"` without a game server, uploading one; scheduling a version still being scanned, checking its scan; a new webhook, or a new `endpoint_url` or signing secret, sending it a test event (`test_webhook`); a database restore, seeing the tables it went back to (`get_database`) and undoing it (`undo_database_restore`); an undo, `get_database`; a new image or shader, checking it (`get_game`); a shader check that passed, sending the same shader (`add_shader`, with its `image` and `buffers` to add); a new credit checkout or refund, `get_credit`; a new Zaisma Pro checkout or a Pro refund, `get_pro`; a kept room deleted, `list_kept_rooms`; a send to every room, `list_rooms`; a scheduled one, `list_room_messages` once it's due and `cancel_room_message`; a kick, `get_room`; an ended room, `list_rooms`; a secret set while the game server has no allowed hosts, `update_game` with `game_server_allowed_hosts`; a database import, `get_database`; `minimum_player_age_years` set to 16 or 18, which passes the versions held only for lifelike gore, `get_version`; a priced item before the Stripe account is connected or can take payments, and a new Stripe account connection, `get_stripe_account`. Other calls answer `[]`; read `next_steps` on every answer, since more calls may fill it.

## The fixed checks are the review

No AI reads an upload. Every version passes Zaisma's fixed checks and the sandbox's limits, and they decide it: the same files always get the same answer, usually in under a minute. A version that passes is ready to publish at once, with nothing reviewing it afterwards, no daily limit, and nothing on the game's meter.

- **What the checks refuse,** each with its fix: crypto miners (in code, in an embedded module or in a `.wasm` file), code that runs text it decodes (base64, character codes or bytes) as code, password fields, and asking for a crypto wallet's seed phrase or private key or for access to a wallet other than Bitcoin's. `check_game` and `zaisma check` give the same findings before you upload. These checks run only on Zaisma's server, so their patterns stay unpublished; the checks for what the sandbox stops are open source with the rest of the upload command (`packages/cli/fixed-checks.mjs`).
- **What the sandbox stops while the game runs,** so trying it does nothing: connections to anything but the game's own files, Zaisma rooms and its own servers; forms that send anywhere; changing the page outside the game; opening sites without a tap; peer connections around Zaisma's relay. The checks note these when they see them, and hold nothing.
- **What a person looks at:** known abuse images (matched and reported as the law requires), another developer's files, a code file too big to read in one go, and a scan that didn't finish.
- **What goes by player reports:** everything no check can see for free and at once, like pictures, typed chat, a game asking for personal details, or lifelike gore. The content rules are the same either way.
- **What watches after publishing:** players' reports, and Zaisma's watchers, which flag a game for a person to look at and change nothing by themselves: a game server on free hosting using far more time than its players explain, players' devices working unusually hard while the game is open, and plays with no real people behind them. For the second, Zaisma adds a small script to every game page that counts, where the browser says (Chrome and Edge), the seconds the game is on screen and the seconds of them the device's processor is under heavy load; only those two numbers leave the game's frame, added up per game and day.
- **Zaisma's own lists wait for a new developer's game:** a listed game plays from its link and tester links at once, and Zaisma's home, browsing and search show it once it has had 10 real players and been live 3 days with no upheld report in the last 3. An established developer's game (`get_access` standing) shows at once, and so does a founding developer's (one who took a personal founder link) and one from a developer Zaisma let publish before publishing opened to every account: invited developers never wait. `is_waiting_for_zaisma_lists` on the game says which.
- **When a live game breaks, roll back first, then fix:** publishing the last version that worked is instant; then publish the fix.

## Holds and takedowns

When Zaisma holds, rejects or takes something down, it says why, the same way in the dashboard, these answers and the MCP: a `review_reason`, with the same parts as an error plus the content rule it's about.

```json
"review_reason": {"code": "taken_down", "message": "The game's login screen asks players for their Steam password.", "content_rule": "malware", "fix": "If it's a mistake, or to say what you'll change, message_zaisma with the game_slug. Until Zaisma restores it, the game can't get new versions or change who can play it.", "message_for_people": "A person at Zaisma took the game down for the reason given. Until Zaisma restores it, the game takes no new versions. If it's a mistake, message Zaisma."}
```

- `code`: stable, one problem per code, from the list below, never the same as an error code; search the forum with it (`search_forum`).
- `message`: what happened and why, in plain words: the code's meaning, or for a person at Zaisma, their own words.
- `content_rule`: the content rule it's about ([zaisma.com/legal/content-rules](https://zaisma.com/legal/content-rules), each rule at `#<rule>`), or `null` when it breaks none, like a check that couldn't finish. A hold names the rule a person checks it against; a rejection or takedown, the rule it broke.
- `fix`: what to do about it, naming the call when there is one.
- `message_for_people`: as in an error (see Errors).

Where it shows:

- **A game's `review_reason`**: why it's `held` or `removed`; `null` while it's `pending` or `live`.

Zaisma acts on `copyright`, `defamation` and `trademark` only when someone sends a notice ([zaisma.com/legal/dmca](https://zaisma.com/legal/dmca), [zaisma.com/legal/defamation](https://zaisma.com/legal/defamation), [zaisma.com/legal/trademark](https://zaisma.com/legal/trademark)), in a game's files and on its covers, backgrounds and title alike, and doesn't judge the notice itself: the game is `held` with `copyright_notice`, `defamation_notice` or `trademark_notice`, and the message says what the notice names. The game can still get new versions: publish one without it, and a person at Zaisma checks it and shows the game again, usually within a day (publishing tells Zaisma; there's nothing more to send). If the notice is wrong, the developer sends a counter-notice instead, which goes to the person who sent the notice; the game is back after 10 working days unless they say they've gone to court. The fixed checks never look for any of these rules.

When a country's law forbids what US law allows (the UK's hatred offences, say), a notice from a court, regulator or police there blocks the game for players in that country only, and everyone else still plays it: it's in the game's `country_blocks` with `country_law_notice`, whose message says which law and what it names, and the `game_blocked_in_country` alert. Players there get a page saying it isn't available in their country (HTTP 451), and Zaisma's lists, its files and Zaisma rooms leave it out there; its preview links still open, so you can check a fix from there. The game keeps its versions and can publish more: publish one without what the notice names, and a person at Zaisma checks it and lifts the block, usually within a day. If the notice is wrong, write to safety@zaisma.com with the game's slug and why. A `country_blocks_changed` webhook says when a block starts or ends.

- **A version's `review_reason`**: a person rejected it, or a report paused the update; `null` otherwise. Its `findings` are what the scan found that holds or rejects it, each `{"code", "severity", "message", "content_rule", "path", "fix", "message_for_people"}`, where `severity` is `reject` (it can't go live: fix what it names and upload again) or `hold` (a person at Zaisma looks first, usually within a day). A finding with severity `info` is a note and holds nothing: `unregistered_link`, `unlisted_address`, `top_navigation`, `relay_bypass`, `external_form` (each something the sandbox already stops) and `api_key_in_files`. A fixable refusal never counts against the developer's standing; a crypto miner or a file antivirus engines flag does.

- **An image's `review_reason`**: why it wasn't approved.
- **`get_history`**: each hold, rejection and takedown with its `review_reason`, kept after it's over.
- **A hold or rejection a person finds wrong:** `message_zaisma` with the `version_id`; a person at Zaisma looks, usually within a day.
- **Errors:** `game_removed` and `not_approved` put the reason's code and message in theirs, and its fix as theirs.

The list lives in `REVIEW_CODES` and the rules in `CONTENT_RULES` (`packages/core/src/review.ts`), and a test keeps this page in step with them. Rule says which content rule a code is about: one rule always, `none` when it breaks none, or `picked` when the person deciding picks it each time.

**The fixed checks**

| Code | Rule | Meaning |
| --- | --- | --- |
| `crypto_miner` | `malware` | The code mines cryptocurrency. |
| `disguised_code` | `malware` | The code runs text it decodes (base64, character codes or bytes) as code, which hides what it runs. |
| `password_field` | `malware` | The game has a password field. Games don't need one, and phishing pages do. |
| `wallet_request` | `crypto` | The game asks players for a crypto wallet's seed phrase or private key, or for access to a wallet other than Bitcoin's. |
| `top_navigation` | none | The code tries to change the page outside the game (the top or parent window's location). The game's frame stops it, so nothing happens. |
| `relay_bypass` | none | The code makes a WebRTC connection from a frame of its own. Zaisma's relay still carries it, so players never see each other's internet address. |
| `external_form` | none | The game has a form that would send what players type to another site. The game's security policy stops it, so it never sends. |
| `antivirus_flag` | `malware` | Antivirus engines flag a file: three or more reject the version, fewer hold it for a person. |
| `unregistered_link` | none | The game opens a site with window.open or a link that opens a new tab. The sandbox blocks that, so players tapping it get nothing. |
| `unlisted_address` | none | The game connects to an address that isn't Zaisma rooms or one of its own servers. The game's security policy blocks it, so the call fails for players. |
| `matches_another_developers_game` | `copyright` | Most of this version's files are already in another developer's game, so a person at Zaisma looks first. |
| `matches_banned_account_files` | none | Most of its files match a game Zaisma took down. |
| `api_key_in_files` | none | A Zaisma API key was in the game's files, so Zaisma turned it off: anyone who plays the game could have read it. |
| `engine_export` | none | The game is a web export from Godot, Unity or another engine, named in the message. Nothing is held: it's a note on what porting it needs. |

**Checks that couldn't finish (no rule broken)**

| Code | Rule | Meaning |
| --- | --- | --- |
| `too_much_code` | none | A code file is bigger than the checks read in one go (40 MB), so a person at Zaisma looks first. |
| `too_many_pictures_inside_packs` | none | The game's packs hold more pictures than image matching checks inside them (10,000), so the first 10,000 were matched. |
| `image_matching_off` | none | Image matching isn't connected, so a person at Zaisma approves each version. |
| `image_matching_failed` | none | Image matching couldn't check every picture and video, so the version waits until it can. |
| `picture_unreadable` | none | A file named as a picture or video can't be opened as one, so it can't be checked. |
| `scan_failed` | none | The scan didn't finish after three tries, so a person at Zaisma looks. |

**From the AI review, which older versions may still carry**

A version the AI review held still reads with its code. Setting the game for 16 and up passes one held only for lifelike gore.

| Code | Rule | Meaning |
| --- | --- | --- |
| `ai_lifelike_gore` | none | The AI review found lifelike gore (photo-real or lifelike injury shown up close), which plays only in games for 16 and up. |

**People and reports**

| Code | Rule | Meaning |
| --- | --- | --- |
| `needs_review` | none | A person at Zaisma needs to look at it first. |
| `report_paused_game` | none | A player report paused the game while Zaisma checks it. |
| `report_paused_update` | none | A player report paused this update while Zaisma checks it; players get the version before it. |
| `rejected_by_zaisma` | picked | A person at Zaisma rejected the version; the message says why. |
| `taken_down` | picked | A person at Zaisma took the game down; the message says why. |
| `copyright_notice` | `copyright` | The owner of a work sent a copyright (DMCA) notice, so players can't open the game; the message says what it names. |
| `defamation_notice` | `defamation` | A private person sent a defamation notice saying the game falsely accuses them of a crime, so players can't open the game; the message says what it names. |
| `trademark_notice` | `trademark` | The owner of a registered trademark sent a notice, so players can't open the game; the message says what it names. |
| `country_law_notice` | none | A notice says the game breaks a law of one country that US law allows, so players in that country can't open it, and everyone else still can; the message says which law and what it names. |
| `developer_account_deleted` | none | The game's developer deleted their Zaisma account, which takes their games down with it. |
| `developer_deleted_game` | none | The game's developer deleted it. |
| `image_rejected` | picked | A person at Zaisma didn't approve the image; the message says why. |
| `link_flagged` | `malware` | Cloudflare lists the link's site for malware or phishing, so the link opens for nobody. |
| `details_rejected` | picked | A person at Zaisma didn't approve the new title or description; the message says why. |

**The shader check** (see Backgrounds), **and the retired listing check**, whose codes older pictures and titles may still carry (no AI reads covers, pictures or titles)

| Code | Rule | Meaning |
| --- | --- | --- |
| `extra_text_on_cover` | none | The cover, square cover or share picture has words besides the game's title, a subtitle and the studio's logo; the message quotes them. |
| `overlay_on_cover` | none | Something is laid over the cover, square cover or share picture: a button, menu, shop panel, badge, sticker, or an arrow or circle pointing at something; the message says what. |
| `search_words_in_title` | none | The title lists what the game is instead of naming it: "Neon Rush: Racing Drift Car Driving Simulator". A name that says what its game is, however long, is fine: "Car Mechanic Simulator". |
| `tag_in_title` | none | The title carries a tag instead of only naming the game: a bracketed tag like [UPDATE], an emoji, or NEW, UPDATE or FREE used as a tag. "+1" and "2x" are fine. |
| `fake_reward` | `malware` | A cover, gallery picture, title or description promises a fake reward or real-money bait, like free Robux, V-Bucks, gift cards or cash; the message quotes it. Players can't open the game until a person looks. |
| `text_on_background` | none | A background has no title, logo or text on it; those go on the cover. The message quotes what it found. |
| `overlay_on_background` | none | Something is laid over a background instead of being part of its world, like a button, badge or sticker, so it doesn't show; the message says what. |
| `shader_does_not_compile` | none | The shader didn't compile; the message gives the first compiler error. |
| `shader_too_slow` | none | The shader took too long to draw a frame in the check, at one of its quality levels; the message says which, how long, and the most it can take. |
| `shader_flashes` | none | The shader flashes more than 3 times a second, which can cause seizures. |

| Rule | What it says |
| --- | --- |
| `child_safety` | Sexual content involving minors, in any form. Zaisma reports it to the National Center for Missing & Exploited Children. |
| `sexual` | Sexually explicit content. |
| `malware` | Malware, crypto mining, phishing, scams or anything that tries to break out of the game. |
| `illegal` | Content that is illegal in the United States, including real-money gambling. |
| `real_people` | Private details about real people, real threats, or calls for real violence. |
| `copyright` | Other people's games, art, music or characters used without permission. |
| `defamation` | False claims that a real private person committed a crime. |
| `trademark` | Other people's trademarks used so that players would think their owner made or backs the game. |
| `personal_details` | Asking players for personal details like emails, real names, birthdays or location inside the game. Every player has a Zaisma ID and name; games with their own accounts link them through Sign in with Zaisma, and anything more happens on the developer's own site. |
| `chat` | Typed chat between players outside Zaisma's chat hosting. In Zaisma rooms, chat goes through room.chat; on your own server, through canChat and checkChat. Preset phrases and emotes are always fine. |
| `crypto` | Cryptocurrency other than Bitcoin: using or promoting other coins, tokens, NFTs or airdrops. A story that mentions one is fine. Bitcoin games are welcome, but not investment advice, mining on the player's device, paying players sats, or asking for seed phrases or permission to spend from a wallet. |
| `purchases` | Selling paid random rewards (loot boxes), including through coins bought with money, or showing prices in coins or gems bought with money without the real price beside each one, even when the coins themselves are sold at a real price. |
| `faked_plays` | Faking plays or players, with bots, scripts or click farms. |

Allowed, even where other platforms ban it (`ALLOWED_CONTENT`): report triage dismisses reports about it.

- Offensive, edgy and dark humor, insults and swearing.
- Jokes and opinions about any group, religion, country or political side. There's no hate-speech rule.
- Mocking, memes and satire of real people, from politicians to celebrities, with their name, face and photo.
- Violence that is gameplay: shooting, fighting, war and horror, including against real people.
- Real wars and history, with their uniforms, flags and symbols.
- Drinking, smoking and drugs as part of a story or setting.
- Casino and card games played for points or coins that cannot be bought or cashed out.
- Trash talk and fiery lobbies: how players talk to each other is up to each game.
- Bitcoin games: teaching it, Bitcoin themes, selling items for sats, and tips.

One kind of content plays only in games for 16 and up: lifelike gore, meaning photo-real or lifelike injury shown up close (dismemberment, torture, exposed organs). Cartoon, pixel and stylized blood are fine for everyone. No check looks for it: players report it, and a person decides. Publishing or giving a tester link such a version while the game is for everyone 13 and up, or lowering the age to `13` while players can reach one, answers `content_needs_minimum_age`. Covers and gallery pictures never show lifelike gore, whatever the age. Players never see the age.

For where each line is, see the yes/no test under each rule at [zaisma.com/legal/content-rules](https://zaisma.com/legal/content-rules).

## Signing in

Make an API key on Developer settings (zaisma.com/dashboard/settings, under Keys) and send it as `Authorization: Bearer zsk_…`. The key is shown once; we keep only a hash. Any account can make up to 10 keys and remove them at any time. Making one needs a passkey: Developer settings adds one the first time, then each key is a tap. Keys are made only there, never through the API or MCP, so an AI can't give itself a new key. Pages on zaisma.com can use the signed-in session instead. Up to 120 requests a minute per account, plus up to 1,000 a minute for sending files. A key lasts until you remove it, or until the end date you gave it (7 days, 30 days, 90 days or a year; `get_access` shows it as `api_key_ends_at`); after that it answers `key_ended`. A key found in public (GitHub's secret scanning, a game's uploaded files or a forum post) is turned off within minutes: it answers `key_turned_off`, saying where it was found, and the games keep running, since games never use keys. That secret never works again; rolling the key gives it a new one. `list_api_keys` shows each key's end date, last use and whether it was turned off.

**Changing a key.** On Developer settings, each key's Change edits it in place: its name and every choice it was made with (what it can do, which games, when it ends, other developers' pieces). Giving it more takes a tap on your passkey, as making one does: higher access in any area, games it couldn't reach, a pieces choice that asks less (Can't download, then Ask me first, then Download freely), or a later end, or none. Less, or a new name, doesn't. **Rolling** gives a key a new secret with the same name and choices, shown once, and also takes your passkey: the old secret stops at once (after a leak) or keeps working for an hour while what uses it switches over (`old_secret_ends_at`). A key Zaisma turned off because it was found in public rolls back to working, and its found secret stops at once; if an old secret still in its hour is found in public, only it stops. Keys are changed and rolled only there, never through the API or MCP, so a key, or an AI holding one, can't give itself more. Each change is in your account's activity.

An AI app that connects by signing in (claude.ai, ChatGPT, any MCP client that can't send a header) gets a connection, made on one Zaisma page: "Connect Claude to your games" says where you go back to, offers Full on all your games with no end date, and Change opens the same choices as a key (a level or a choice per area, which games, an end date). Continue needs a tap on your passkey, as making a key does; every sign-in asks, with no remembered yes. A connection is listed with your keys on the account page and in `list_api_keys` (`kind: "connected_app"`, with `connected_app_host`), is held to what you chose exactly as a key is, lasts until you remove it or its end date, works only at `/mcp`, and can never make keys. Change on Developer settings edits a connection's choices the same way, with the same passkey rule; its name is the app's own, and it has no secret to roll, since its tokens renew every hour: to start over, remove it and connect again. Connecting the same app again replaces its old connection. Any account can have up to 10 connected apps, counted apart from its 10 keys.

Any account can make, upload and publish games, from the dashboard, the MCP and the upload command alike; what every version passes, and when a new developer's game joins Zaisma's lists, is under The fixed checks are the review. Links to other sites wait for the account's standing (below).

### Standing

Every account earns standing from plain facts, never a hidden score, and nobody else sees it. An account is **established** once it's 14 days old, 20 different returning players have played its games, and nothing was ruled against it in 30 days (a version rejected, or a game taken down; a hold or a listing reason isn't a ruling). A founding developer, an account that took a personal founder link, is established from the moment it takes it, as Zaisma's own accounts are; a ruling or a ban closes it all the same. A returning player is a signed-in player whose plays counted on your games on 2 different days, with an account at least 7 days old that has played on 3 days; guests, your own account and accounts Zaisma stopped or banned never count. Players are counted once a day.

| Power | Opens |
| --- | --- |
| Zaisma's own lists (home, Browse, search) | From the first day, for listed games |
| Links on trusted domains (see Registered links) | From the first day |
| Links to any other site, for signed-in adults | Once established, or at once with a card that paid Zaisma (a top-up or Zaisma Pro) or a connected Stripe account that can take payments |
| Search engines (the sitemap, and no `noindex` on game pages) | Only once established |

A ruling closes links to other sites and search engines at once, for 30 days; a ban closes them for as long as it lasts. A rejection a person at Zaisma finds wrong and approves (`message_zaisma` with the version's ID asks for one) stops counting at once: the 30 days run from the last ruling still standing, or there's no wait, and the game's history says `ruling-overturned`. `GET /access` answers `standing`: `{ is_established_developer, outside_links_enabled, search_engines_enabled, returning_player_count, minimum_returning_player_count, account_age_days, minimum_account_age_days, has_card_or_stripe_account, last_ruling_at, ruling_wait_ends_at, message_for_people }`, where `message_for_people` says what's open and what opens next. The game dashboard's Links say the same under the field.

### Bans

Zaisma can ban an account for breaking the content rules. A developer ban (`ban_scope` `developer`) takes down the account's games and answers `account_banned` (403) to every call but `GET /access`, `GET /games` and a game's export (`GET /games/:slug/export` and its download), so the developer keeps their work; playing still works. A whole-account ban (`whole_account`) closes the account: no sign-in, no session, no API key. A ban carries over the cards that paid Zaisma, the connected Stripe account and the email, never a device or network: another account can't connect that Stripe account (`stripe_account_banned`) or add that email (`email_banned`), and a version most of whose files match a banned account's game is held with `matches_banned_account_files` until a person looks. To appeal a ban, write to safety@zaisma.com with the username; a person reads every appeal and answers.

### Connected apps (OAuth)

For people writing an MCP client: Zaisma follows the MCP authorization spec. `POST /mcp` without a token answers 401 with `WWW-Authenticate: Bearer resource_metadata="https://zaisma.com/.well-known/oauth-protected-resource/mcp", scope="mcp"`. That document (RFC 9728) names `https://zaisma.com` as the authorization server, whose metadata is at `/.well-known/oauth-authorization-server` (RFC 8414). An app names itself by a client ID metadata document (an https URL whose JSON has the same `client_id`, a `client_name` and up to 10 `redirect_uris`; read again after a day), or registers at `POST /oauth/register` (RFC 7591; up to 10 a minute from one address, with `token_endpoint_auth_method` `none`, `client_secret_basic` or `client_secret_post`). Redirect URLs are https, or http on `localhost` and `127.0.0.1`. Then the authorization code flow at `/oauth/authorize` and `/oauth/token`, with PKCE S256 always and `resource` `https://zaisma.com/mcp` when sent (RFC 8707); the one scope is `mcp`, and `openid`, `profile` and `offline_access` are accepted and dropped. The access token (`zat_…`) lasts an hour and works only at `/mcp`, where an ended one answers `access_token_ended` and the REST API answers `token_not_for_api`. The refresh token (`zrt_…`) lasts as long as the connection and works once: each refresh answers new tokens. One used again within a minute is refused with `invalid_grant`; one used again later removes the connection, since only a stolen copy does that.

### What a key can do

A key can be limited, for CI and collaborators, to some of your games and to what it may do: one of four levels, or a choice per area.

| Level | What it can do |
| --- | --- |
| `full` | Everything. |
| `publish` | Upload and publish versions, change games, their secrets and tester links, and post on the forum. Reads everything else; can't run SQL, change saves, sign-in apps, webhooks or credit. |
| `upload` | Send files and make versions (drafts), and read everything. Can't publish, change games or post on the forum. |
| `read` | Read games, versions, stats, the database, saves, items and purchases, the forum and hosting credit. Changes nothing. |
| `custom` | A choice per area, below. |

| Area, in `area_access` | Choices | What it covers |
| --- | --- | --- |
| `game_access` | `read`, `write` | read: list and get games, with images, versions, scans, tester links and secrets' names. write: also details, visibility, images, tester links, secrets, the hosts its game server calls, and new games. |
| `version_access` | `read`, `upload`, `publish` | upload: send files and make versions, which wait as drafts. publish: also publish, schedule and roll back, and make versions with `publish_when_approved`. |
| `stats_access` | `none`, `read` | Stats, player reports and history. |
| `database_access` | `none`, `read`, `write` | read: tables, indexes, use and `export`. write: run SQL (`query`, `batch`), `import` and restore to a time. |
| `save_access` | `none`, `read`, `write` | Players' cloud saves. read: read them and their copies. write: change, reset and restore them. |
| `purchase_access` | `none`, `read`, `write` | Items and purchases. read: the items, purchase settings, purchases and receipts. write: set and remove items, change purchase settings, grant items and refund. `read`, `upload` and `publish` keys read them; only `full` writes. |
| `forum_access` | `none`, `read`, `write` | write: post, reply, vote, follow, message Zaisma and give feedback on pieces (`give_piece_feedback`), in your name. |
| `sign_in_app_access` | `none`, `read`, `write` | Sign-in apps. |
| `webhook_access` | `none`, `read`, `write` | Webhooks. |
| `credit_access` | `none`, `read`, `write` | Hosting credit (see Hosting and credit) and Zaisma Pro (see Zaisma Pro). read: the balance, top-ups and spending, and the plan. write: also start a top-up, refund one, start, change or stop the monthly credit plan, start, cancel, resume or refund Pro, and change a game's `monthly_budget_cents`. A first or higher budget, and a higher plan level, need your passkey (see Spending needs you, under Hosting and credit). |
| `stripe_account_access` | `none`, `read`, `write` | The Stripe account sales go to (see Selling with the buy sheet). read: whether it's connected and can take payments. write: also ask for a connection link, turn Stripe Tax on or off, and disconnect. Connecting itself needs your passkey on zaisma.com (`confirmation_needed`). `read`, `upload` and `publish` keys read it; only `full` writes. |

Apart from the levels, every key and connected app has a `piece_fetch_mode`, chosen when it's made: whether what holds it may fetch other developers' pieces from the marketplace (see The developer marketplace). `ask`, the default: only the pieces you said yes to on zaisma.com. `free`: any piece it can see. `none`: never. Your own pieces never ask, whatever the key.

Every key sees its games and their versions, so `game_access` and `version_access` start at `read`. A key limited to some games lists only those, reaches only those games' forum topics (a topic about another game answers `key_not_allowed`), can't make games, and can't reach sign-in apps, webhooks, hosting credit or the Stripe account, which belong to your whole account. Public profiles (`GET /players/:player_id`) and `GET /access` work with any key. `GET /activity` and `GET /api-keys` need a full key for all your games: they show where your account and its keys are used from. A call a key doesn't reach answers `key_not_allowed` (403), saying what it would need.

Every call is checked before any of it runs, in this order: the key's access, what the path names (your game, webhook or sign-in app, or a forum topic you can see), the inputs (closed), each input that needs more than the call (`publish_when_approved`), and what the inputs name (a forum post's `game_slug`, a webhook's `game_slugs`, a version's `files`, a `known_issue_topic_id` or `topic_id`), with a key limited to some games held to those. Someone else's game, webhook, sign-in app or private topic is answered exactly as one that isn't there (`no_game`, `no_webhook`, `no_sign_in_app`, `no_topic`), and so is a file only someone else sent (`files_missing`).

| Call | What it does |
| --- | --- |
| `GET /whats-on` | What the home's window shows right now: `event` and up to 3 `cards` (MCP `get_whats_on`) |
| `GET /showcase` | Bring Your Game: its dates, entries and winner (MCP `get_showcase`) |
| `PUT /games/:slug/showcase-entry` | Enter the game in the showcase (MCP `enter_showcase`) |
| `DELETE /games/:slug/showcase-entry` | Take it out until it closes (MCP `leave_showcase`) |
| `GET /jams` | The weekly jam: `open_jam`, `playing_jam` and `winners_jam` (MCP `get_jams`) |
| `PUT /games/:slug/jam-entry` | Enter the game in this week's jam (MCP `enter_jam`) |
| `DELETE /games/:slug/jam-entry` | Take it out while the make week runs (MCP `leave_jam`) |
| `GET /playing-now` | Everyone playing on Zaisma right now: `playing_now_player_count` and the `busiest_games`. See Who's playing on Zaisma. |
| `GET /status` | Whether each part of Zaisma answers right now, its uptime over 90 days and every stretch one was down. See Whether Zaisma is up. |
| `GET /access` | What the key you called with can do: `{ "access": { api_key_name, api_key_ends_at, access_level, area_access, game_slugs, piece_fetch_mode }, "banned_at", "ban_scope", "credit_balance_cents", "plan" }`. `banned_at` and `ban_scope` (`developer` or `whole_account`) say when and how far Zaisma banned the account, or are `null` (see Bans). `credit_balance_cents` is your hosting credit, or `null` when the key can't read it (`credit_access` `none`, or a key limited to some games). `plan` is `free` or `pro` (see Zaisma Pro). `standing` is what the account has earned and what each power needs (see Standing), and `next_steps` offers `top_up_credit` and `connect_stripe_account` while a card or Stripe account would open links to other sites. `area_access` has every area's choice, whatever the level; `game_slugs` is `null` for every game you have and will make. From the dashboard's session, `api_key_name` is `null` and access is full. |

### Your account's activity

| Call | What it does |
| --- | --- |
| `GET /api-keys` | Your API keys and connected apps, newest first: `api_keys`, each with `api_key_name` (a connected app's own name), `kind` (`api_key`, or `connected_app` for an AI app connected by signing in), `connected_app_host` (where a connected app sends you back, like `claude.ai`; `null` for a key), `access_level`, `area_access`, `game_slugs`, `created_at`, `last_used_at`, `last_used_where` (what it was last used with and from where; `null` when unknown or the account doesn't keep where it's used from), `last_use_kind` (`api`: the API, the upload command, CI or a script; `mcp`: an AI through the MCP; `null` before its first use), `old_secret_ends_at` (while a rolled key's old secret still works), `ends_at` (`null` when it lasts until removed), `turned_off_at` and `found_in` (`github`, `game_files` or `forum_post`) with `found_at_url` when Zaisma turned it off because it was found in public, and `is_this_key`. It needs a full key for all your games. |
| `GET /activity` | Your account's security activity from the last 90 days, newest first, 50 a page: `events`, each with `kind`, `description`, `sign_in_kind` (`password`, `passkey`, `email_code`, `google` or `discord` for a sign-in on a new device), `subject_name` (the passkey's device or the key's name), `done_by` (`you`, `api_key`, `ai` or `zaisma`), `api_key_name`, `device`, `network_name`, `city_name`, `region_name`, `country_code`, `connection_address`, `happened_at` and `security_alert_status` (below); `unseen_security_alerts`, the security alerts no email told the account about that still wait in its inbox, newest first, up to 10, each like an event; `next_cursor` (pass it as `cursor` for older events, `null` on the last page); and `where_used_from_enabled`. It needs a full key for all your games, since it shows where your account is used from. Keep where my account is used from changes only on the account page, so an AI can't turn it off and erase where it was used from. A game's changes are in its history. |

**Security alerts.** The risky moments are security alerts: a sign-in on a new device from a network the account hasn't signed in from in 90 days, a password or email added, changed or removed, a passkey removed, an API key made, given more, rolled, used from a new place or turned off because it was found in public (or its old secret was), a key or AI app deleting a game's kept worlds, an AI or app connected, and an app Zaisma disconnected because its refresh token was used twice. Each is emailed to the account (an email change or removal to the old address too), at most 10 an hour; each also waits, flagged, in the account's inbox (Was this you?), until it presses That was me there. Each event's `security_alert_status` says which: `emailed`, `unseen` (no email told it, and it's still waiting in the inbox), `seen`, or `null` when it isn't an alert. Answering is only in the inbox on zaisma.com, so a key can't hide them. A `security_alert` webhook (see Webhooks) sends each one as it happens.

## Games

| Call | What it does |
| --- | --- |
| `GET /games` | Your games, each with its `alerts` (see Alerts below), and `unread_topic_count`: how many of your forum topics Zaisma has replied to or changed since you last opened them. |
| `POST /games` | Make a game: `{"title", "slug"?, "short_description"?, "description"?, "search_title"?, "search_description"?, "glass_tint_color"?, "devices"?, "controls"?, "genres"?, "screen_orientation"?, "play_modes"?, "cloud_saves_enabled"?, "account_offer_enabled"?, "deleted_account_erase_enabled"?, "friend_joins_enabled"?, "performance_measuring_enabled"?, "microphone_enabled"?, "not_for_children_reasons"?, "touch_pad"?, "multiplayer_mode"?, "room_browsing"?, "account_requirement"?, "minimum_player_age_years"?, "game_server_allowed_hosts"?, "own_server_urls"?, "links"?, "link_out_url"?}`. It starts as a draft that only you can see. Publishing is never limited, but an account holds at most 50 games that no real players play; a game with players frees its slot. |
| `GET /games/:slug` | One game with its `alerts` (see Alerts below), `playing_now_player_count` (the exact number of people playing it now: browsers that pressed Play and still have it on screen, and players in your Zaisma rooms, each counted once however many rooms they sit in, from the last 6 minutes; players see it from 3 up), `in_room_player_count` (players in your Zaisma rooms now: the ones a publish with `match_update_mode` `"now"` drops and reloads), `images`, `clip` (see Clips), `versions` (newest first, each with its `review_reason` and scan `findings`) and `testers`. |
| `PATCH /games/:slug` | Change any of `new_slug` (the game's link, only while `can_change_slug`: a draft or private game never published, with no tester links or kept rooms; else `slug_locked`), `title`, `short_description`, `description`, `search_title`, `search_description`, `visibility`, `devices`, `controls`, `genres`, `screen_orientation`, `play_modes`, `cloud_saves_enabled`, `account_offer_enabled`, `deleted_account_erase_enabled`, `friend_joins_enabled`, `performance_measuring_enabled`, `microphone_enabled`, `not_for_children_reasons`, `touch_pad`, `room_browsing`, `multiplayer_mode`, `account_requirement`, `minimum_player_age_years`, `game_server_allowed_hosts`, `own_server_urls`, `links`, `glass_tint_color`, `demo_game_slug`, `full_game_link_name`, `full_game_release_status`, `steam_link_tag_enabled` (a demo of a game sold elsewhere, see Demos), `full_game_item_name` (the game's price to play, see "Sell your game once" under Items and purchases; it needs `purchase_access` `write`), `monthly_budget_cents` (the game's monthly budget from your hosting credit, see Hosting and credit; it needs `credit_access` `write`, and a first or higher budget answers `confirmation_needed`). Leave out what stays the same; `null` clears it. Answers with the `game`, `review_message` (set when new words wait for review), `game_server_problem` (why the game's own game server can't run yet, or `null`) and `next_steps`. |

A game looks like: `slug`, `page_url`, `can_change_slug`, `title`, `description`, `short_description`, `is_short_description_written`, `search_title`, `search_description`, `visibility`, `is_waiting_for_zaisma_lists` (a listed game from a new developer who isn't established or a founding developer, waiting for real players and a few quiet days before Zaisma's own lists show it; its link plays meanwhile), `zaisma_lists_wait` (where a live waiting game stands, null when it isn't waiting or isn't live: `is_held_by_reports`, true when reports a person or triage upheld hold it, never who reported or what they wrote, and `progress`, null when only a report holds it: `live_duration_days` of `minimum_live_duration_days`, `counted_player_count` of `minimum_counted_player_count` and `quiet_duration_days` of `minimum_quiet_duration_days`, the same limits that open the lists every hour), `review_status`, `review_reason`, `erases_at`, `is_erase_now_allowed`, `country_blocks`, `devices`, `controls`, `genres`, `screen_orientation`, `play_modes`, `cloud_saves_enabled`, `account_offer_enabled`, `deleted_account_erase_enabled`, `friend_joins_enabled`, `performance_measuring_enabled`, `microphone_enabled`, `not_for_children_reasons`, `is_open_to_children`, `child_access_status`, `touch_pad`, `multiplayer_mode`, `room_browsing`, `account_requirement`, `minimum_player_age_years`, `game_server_allowed_hosts`, `own_server_urls`, `has_ticket_secret` (whether its own server has a ticket secret for voice, see Voice), `links`, `link_out_url`, `link_out_who_can_open`, `link_out_review_reason`, `details_waiting_for_review` (an older title or description still waiting for a person; new words apply at once), `glass_tint_color`, `monthly_budget_cents` (`null`: no paid hosting), `purchase_label` (what the game page says it sells, see Items and purchases), `refund_policy` and `refund_policy_text` (`null` until it states one), `full_game_item_name` (`null`: free to play), `demo_game_slug` (`null`: no demo), `is_demo`, `full_game_link_name`, `full_game_release_status`, `steam_link_tag_enabled` and `steam_link_tag_url` (see Demos), `first_published_at` (when it first went live; it never moves), `big_update_at` (the last marked big update; `null`: none yet), `jam_entry` (the weekly jam it's entered in; `null`: none), `showcase_entry` (its entry in the showcase, see Bring Your Game; `null`: none), `recently_updated_at` (where Browse's Recently updated places it) and `updated_at`.

- **visibility:** `draft`, `listed` (home page, search and search engines), `unlisted` (anyone with the link, never in lists or search engines) or `private`. Draft and private games open only through preview links and tester links (below), and on their own page for their developer, signed in. There a multiplayer game plays online while the page plays the live version; a newer version not yet published plays alone, and joining a room says so. A game is listed only with at least one gallery picture, sent or approved: `listed` without one answers `gallery_picture_needed`, and so does removing the last gallery picture of a listed game.
- **review_status** is ours and separate: `pending` (no version has passed review yet), `live`, `held` or `removed`, and `review_reason` says why it's held or removed (see Holds and takedowns). Changing visibility never undoes a takedown.
- **country_blocks** lists the countries whose players can't open the game, each `{ country_code, country_name, review_reason, blocked_at }`, `[]` for none (see Holds and takedowns).
- **page_url:** the game page's link. Query parameters on it that the page doesn't read itself go on to the game, so `?level=3` or `?sound=1` reaches `location.search` as on your own site. The page's own are `room`, `server`, `watch`, `play`, `buy`, `theme`, `state`, `screen`, `preview_bar`, `preview_save`, `parts` and `room_order`; the room's code, server and `watch=1` reach the game too. A query up to about 1,900 characters once URL-encoded goes on whole; a longer one goes on without the game's own.
- **play_modes:** how it's played, shown on the game page with icons: a list with one entry per way to play, like `[{"mode": "single"}, {"mode": "online", "minimum_player_count": 2, "maximum_player_count": 4, "play_style": "co-op"}]`. `mode` is `single`, `local` (together on one device or screen) or `online` (each on their own device). `single` takes no counts; the others need `minimum_player_count` (2 or more) and `play_style` (`co-op`, `versus` or `both`), and `maximum_player_count: null` means no limit ("2+ players"). Answers give every key, `null` where it doesn't apply. `null` clears it.
- **devices:** any of `phone`, `tablet`, `computer`. **controls:** any of `touch`, `keyboard_mouse`, `gamepad`, `phone_remote`, `camera`. The last two are the motion controls (a phone held as a remote, the player's movement in front of a camera; `window.zaismaMotion` in the game view's script; `await zaismaMotion.setUp({ controls: ["phone_remote", "camera"] })` has Zaisma's own window guide the player through connecting the phone and stepping into the camera's view, and answers `{ setup_status: "ready" }`, or `"closed"` when the player closed it or chose another way to play; call it from the player's press, and a phone that sleeps or a camera that stops brings it back by itself, with a `zaisma:motion-setup` event each time; draw no QR code or setup guide of your own; `setUp({ controls: ["tracked_tool"] })` adds the phone held as a tracked tool, which the camera finds by its screen, and gives each player a `tool` with where it is, or `null` when the player turned the screen signal off): a game that lists one says so on its page, "Plays with a phone as a remote or a camera", and one whose only controls are motion ones says it needs them, "Needs a camera". **screen_orientation:** `portrait`, `landscape`, `either` or `null` (not set).
- **genres:** up to 3, different, from one list: `action`, `adventure`, `role_playing`, `shooter`, `strategy`, `simulation`, `racing`, `sports`, `fighting`, `platformer`, `puzzle`, `horror`, `survival`, `sandbox`, `card_and_board`, `party`, `rhythm`, `visual_novel`. Players filter Browse by them: a genre's own list is `zaisma.com/games?genre=<genre>` (`?genre=horror`; a value that isn't a genre shows every game). They come back in that order; `[]` clears them, and a game with none shows under All. Multiplayer isn't a genre: Browse's Multiplayer filter reads `multiplayer_mode` and `play_modes`. `["role_playing", "strategy"]` is right; `["rpg"]` or 4 genres answer `bad_genres`.
- **cloud_saves_enabled:** `true` (the default) copies signed-in players' browser saves (localStorage and IndexedDB) to their account, so their progress follows them to any device with no code in the game, up to 5 MB per player; see Cloud saves for what counts and what to do past it. Set `false` for games that keep their own saves on a server. When a player has played on two devices, the progress played most recently wins and the other is kept as an earlier version; Zaisma never asks the player which to keep.
- **account_offer_enabled:** `true` (the default) shows guests the "Keep your progress" card once they have progress and have played 5 minutes: beside the game, it offers a free account to keep their progress. Set `false` for games that offer accounts their own way, with `Zaisma.player.signIn()`.
- **deleted_account_erase_enabled:** `true` (the default): when a player who played the game deletes their Zaisma account, Zaisma erases their rows from the game database, as `POST /games/:slug/database/erase-player` does, as well as sending `account_deleted` to your webhooks. Set `false` if the game must keep some of their rows (records the law says to keep, say), and handle the `account_deleted` event yourself.
- **multiplayer_mode:** `none`, `relay` (Relay: Zaisma passes messages between players; each player's game decides, no server code) or `dedicated_server` (Dedicated server: your server code runs each match on Zaisma and decides, so players can't cheat past it). `own` is taken as `dedicated_server`; answers say `dedicated_server`. The dedicated server is your game server, from the live version's `zaisma-server/` folder (`index.js` first, importing the folder's other `.js`, `.json` and `.wasm` files, with every other file there a data file it reads with `room.readDataFile`) or one `zaisma-server.js`, runs on Zaisma rooms in a sandbox that calls only the hosts in `game_server_allowed_hosts`, with the game's secrets as `room.secrets` and its own SQLite database as `room.database` (see "Your game server on Zaisma" and "The game database" in the README, and The game database below to read and change it yourself). If the live version has no game server, or one over 500 files, 64 MB or 32 MB of code, the change is saved and `game_server_problem` says why; rooms open once a version that works is published. Games on a game server built into Zaisma show `built-in` and can't change it themselves (`built_in_server`). Rooms on the previous setting end within a minute.
- **room_browsing:** for games on Zaisma rooms (`multiplayer_mode` other than `none`), where open rooms are listed so players can join them: `page` (the default) on the game page and to the game through `Zaisma.rooms.list()`, `game` only to the game (for games with their own lobby or server browser), or `off`. Room codes and invite links work either way, and the game can hide single rooms itself (see Multiplayer in the README). Whatever the setting, every game's page and the home say how many are playing now once it's 3 or more, for every game and not only multiplayer ones (no names); `GET /games/:slug` gives you the exact number. Rooms on your own servers aren't listed or counted.
- **friend_joins_enabled:** `true` (the default) lets Join on zaisma.com (a friend's face on /friends, "Alex is playing" on the game page, a profile's Playing now) and `Zaisma.friends.list()` take a player into the room their friend is in, for any game with rooms (Zaisma rooms, or its own servers through `Zaisma.friends.setRoom`). `false` grays Join as "This game doesn't take joins". One room turns it off instead, shown as "Private room": `Zaisma.joinRoom({ friendJoinsEnabled: false })` from the player who makes it, or `room.setFriendJoinsEnabled(false)` (the game server's, or the host's with the relay). It isn't a lock: a room's code or link still reaches it, so close the room (`setOpen(false)`) or answer `false` from `canJoin` to keep players out.
- **performance_measuring_enabled:** `true` (the default) has Zaisma measure how the game runs on players' devices, for `performance` in the stats (Play stats, below). `false` stops Zaisma adding its measuring script to the game's pages at all, and the stats answer `performance: null`.
- **not_for_children_reasons:** which of these are in the game: `blood` (blood or gore), `scary` (scary scenes), `grown_up_themes` (drugs, gambling, sex or swearing) and `player_text` (players write to each other outside Zaisma's chat, signs and drawings included). `[]` says none is; `null` (the default) is not answered. Children under 13 play on accounts their parents made, which have no chat, and find a game only once it's `[]`, when their parent said yes to other developers' games. `is_open_to_children` says whether they can now: it also needs the game live, listed, free to play, for 13 and up, off your own servers and playable without a camera. A report that it isn't right for them closes it to children alone until a person looks (`child_access_status` `closed_by_report`). An answer a person finds false closes all your games to children, and links to other sites and search engines wait 30 days, as after a rejected version. Whether any player is a child is never said.
- **microphone_enabled:** `false` (the default) means the game is never allowed the microphone. `true` lets it ask players for it, for voice chat in rooms (`room.voice`) or a game played by voice. Browsers keep a player's yes for zaisma.com, not for one game, so where the browser already keeps one from another game, the game page asks the player once for this game before it plays (on that device); Not now plays without the microphone.
- **touch_pad:** `null` (the default) or an on-screen pad for phones, for a game not built on `@zaisma/input` that reads the keyboard: `{ "stick_keys": "wasd" | "arrows" | null, "buttons": [{ "label": "Jump", "key": "Space" }] }`. The stick holds the game's movement keys as a thumb pushes it, and each of up to 4 buttons holds its key (as `KeyboardEvent.code` names it) while pressed, sent to the game as the keyboard's own presses. It's drawn inside the game's frame once a thumb lands, never on a computer. Esc, F1, F11, F12 and the system key can't be held. A game on `@zaisma/input` has its own touch controls and needs none.
- **account_requirement:** what the game needs a Zaisma account for. `none` (the default): guests play everything, and signed-in players play as their account. `multiplayer`: guests play alone; only signed-in players get player passes, so a guest's `Zaisma.player.getPass()` and `Zaisma.joinRoom()` fail with `error.code` `"account_needed"` (show your own message, or ask them to sign in without leaving the game with `Zaisma.player.signIn()`), and room links ask guests to sign in first. `whole_game`: the game page says "Needs a Zaisma account" and Play asks guests to sign in first; only signed-in players get player passes. Passes are the backstop: Zaisma rooms also turn away guest passes given before the change, and your own servers can check a pass's `kind` claim for the same. Players under 13 can't make accounts, so they can't play games that need one.
- **minimum_player_age_years:** the youngest age that can play, even when the game's content suits everyone. `13` (the default): everyone, guests included as `account_requirement` allows. `16` or `18`: only accounts that old; younger accounts don't find the game on Zaisma (home, More games, friends' Playing now, profiles), and a link to it says "This game isn't open to your account." Only accounts have an age, so above 13 the game needs an account for the whole game: giving `16` or `18` alone sets `account_requirement` to `whole_game` too, and any other `account_requirement` while it's above 13 is refused with `accounts_needed_for_minimum_age` (set it back to `13` first; that leaves `account_requirement` as it is). Zaisma enforces it: Play, player passes, the relay and requests to your game server turn away younger accounts with `game_not_open_to_player`, and Zaisma rooms remove ones already playing when you raise it. Tester links follow it (testers then need an account); your own previews don't. Neither your game nor your own servers ever learn a player's age: a pass never carries it, and a younger account never gets one. Lifelike gore needs `16` or `18`: see "Allowed, even where other platforms ban it" under the content rules.
- **game_server_allowed_hosts:** the hosts the game's own game server can call with plain `fetch()` (game server reach): your own server, a payment provider, Discord, GitHub. Up to 20 host names, like `["discord.com", "api.github.com"]`, or `"*.example.com"` for every name under example.com (not example.com itself); `[]` (the default) for none, and the whole list each time. No `https://`, paths or ports: every call is https, never to an IP address, this computer or Zaisma's own domains. Live within a minute, with no approval by Zaisma, and kept in the game's history; players don't see it (the game page names only servers their browser connects to). Calls send up to 5 MB, get 10 seconds, aren't redirected (a redirect comes back to your code), and a game makes up to about 600 a minute in each place. A call to anything else throws an `OutsideCallError` in the game server, with a `code` (`not_https`, `unreachable_host`, `host_not_allowed`, `outside_call_limit`, `too_big`, `outside_call_timeout` or `outside_call_failed`) and a `fix`; the stats' `game_server_errors` show it. Raw sockets (`connect()` from `cloudflare:sockets`, `node:net` and `node:tls`) aren't offered: opening one throws. The game server reaches the game's database, receipts and rooms through `room` and `server` while a handler runs, and `env` from `cloudflare:workers` is empty. The tokens it needs go in its secrets (below).
- **own_server_urls:** your own servers the game connects to from players' browsers: a game server you run with `@zaisma/game-server` (`Zaisma.joinRoom({ serverUrl })`), your own relay or your own API. Up to 5 addresses, each `wss://` or `https://` and the name, with a port if it needs one and nothing after it, like `["wss://play.example.com", "wss://eu.example.com:8443"]`; `[]` (the default) for none, and the whole list each time. Never an IP address, this computer (`localhost`) or Zaisma's own domains. `wss://` and `https://` of one server count once, and the game may use either. Live at once with no approval by Zaisma: players' next page load connects (a relay of your own within 5 minutes), and friends' Join can send them to rooms there. Kept in the game's history, and the game's ⋯ menu names them in neutral words: "Online play runs on the developer's own server: play.example.com". As with a link out, what players send there is beyond what Zaisma sees, so from the moment a game has one, its page says so under the title and Play first shows a warning naming the hosts, with one Play to go on (once a browser session per game; autoplay and room links ask too). A report against such a game for child safety, something illegal, malware or a harmful site takes it out of Zaisma's own lists at once until a person decides (its link still plays), and report triage never closes such a report by itself. Games that only use Zaisma rooms show nothing. Everything a game shows players is under the content rules wherever it comes from. Not for the servers your game server on Zaisma calls: that's `game_server_allowed_hosts`. From a terminal: `zaisma own-servers <slug> wss://play.example.com`.
- **links:** the game's registered links, which it opens with `Zaisma.links.open` (Registered links, below); `[]` (the default) for none, and the whole list each time.
- **full_game_item_name** and **demo_game_slug:** a game that sells itself once, and its free demo; see "Sell your game once" under Items and purchases. `null` (the default): free to play, no demo.
- Titles, descriptions, patch notes, tester link and sign-in app names, and forum titles and posts take any language and emoji, but no invisible characters or characters that flip text direction (zero-width spaces, direction overrides, byte order marks and the like): the call answers `bad_<field>` naming the character as `U+XXXX`.
- **A listing's words.** `short_description` is one line of up to 140 characters beside the cover, a glance at what the game is: the game page's main card, the home's featured game, search results and shared links show it. Until you write one (`is_short_description_written` false) it's the About's first sentence. `description` is the About, up to 4,000 characters, shown only in the game page's About, in the forum's Markdown: `#` headings, `**bold**`, `*italics*`, `~~strikethrough~~`, lists (`-`, `*`, `1.`), `>` quotes, `` `code` `` and emoji. A link there becomes a link only to a zaisma.com address; any other stays its words, and nothing in it loads from another site (no pictures, no video players). `search_title` (up to 70 characters) and `search_description` (up to 160) are what search engines and link previews show; `null` falls back to the title and the short description. `null` clears any of the three.
- A new title or description shows at once: no AI reads it. One promising a fake reward (free Robux, V-Bucks, gift cards or cash) is refused when sent (`fake_reward_words`, quoting the words); the rest goes by players' reports.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/reports?cursor=` | Player reports from the last 90 days (`period_duration_days`), counted by reason in `reasons` (`reason`, `label`, `open_count`, `closed_count`), and `bug_reports`: reports that report triage sorted as bugs, each with `player_text`, a one-line `summary`, the `version_id` they played and `reported_at`, and `player_reports`: reports about one of your game's players that Zaisma passed to you, newest first, up to 50, each with its `reason` (`harassment`, `cheating`, `other`, or one of the four Zaisma looks at itself when a person passed it on: `real_life_threat`, `personal_details`, `following_after_block`, `sexual`; age reports, `wrong_age` and `under_13`, stay with Zaisma), `player_text`, `chat_messages` (the reported player's own chat lines the reporter ticked, up to 20, from the reporter's screen: `from_player_id`, `text` and `sent_at`; `[]` when none; the reporter's own lines never leave Zaisma, since their text and times would say who reported), `reported_player_id`, `reported_player_name`, `room_code`, `version_id` and `reported_at`. How players treat each other is your game's call, with mute and block always there; Zaisma itself acts only on threats that reach into real life, sharing someone's personal details, following someone after they blocked them, and anything sexual toward a teen. Pass the `next_cursor` from your last call as `cursor` to get only the bug and player reports that arrived after it. Child-safety reports are never counted or shown, and no report says who sent it. |
| `GET /games/:slug/stats?period_duration_days=30` | How the game is played, up to 90 days (`play_stats`, see Play stats below), how many accounts have it in their favorites now (`favorite_count`, never who), a demo's presses on its full game's button (`full_game_presses`, see Demos; `null` for a game that isn't one), how it runs on players' devices (`performance`, the same section), and multiplayer use per day in `multiplayer_days`: `date`, `room_count`, `room_play_duration_min`, `message_count` (messages and bytes players sent), the day's room traffic per player a second (`inbound_messages_per_player_sec`, `inbound_size_bytes_per_player_sec`, `outbound_messages_per_player_sec`, `outbound_size_bytes_per_player_sec`, divided by its player time, each message out counted once per player it reached) and `game_server_cpu_duration_sec`, the time the game's own game server ran in its rooms (each call's time less its waits on the database, other servers and its own timers). `hosting_use_this_month`: the game's month on its one hosting meter (see Hosting and credit): `free_used_pct`, `shares`, `is_paused`, `paused_reason`, `paused_at`, `resets_on_date`, `monthly_budget_cents`, `spent_from_credit_cents`, and the raw counts behind it, facts for tuning that are never priced on their own: `room_play_duration_hours` on Zaisma rooms, `relayed_size_bytes` (the data Zaisma's relay sent the game's players for their connections to each other, read from Cloudflare about once an hour), `game_server_cpu_duration_sec` (its rooms, and requests, schedule runs and webhooks past their first 10 ms), `request_count` (requests, webhook events and schedule runs), `written_row_count`, `read_row_count` and `database_size_bytes`. Rooms on your own server aren't counted. `room_traffic`: this month's traffic per player a second (the same four numbers), `message_types`, its 10 biggest message types by bytes (`message_type`: a message's `data.type`, or `(none)`, `(bytes)`, `(zaisma)` for Zaisma's own, `(state)` for state sync's updates (`stateSyncEnabled`) and `(other)` past a room's first 20; `direction` `inbound` or `outbound`; `message_count`, `size_bytes`, `largest_size_bytes`, `average_size_bytes`), and `traffic_hints`, each a `code` and a `message` with the game's numbers: `json_messages_large` (a JSON type averages 512 bytes or more at 5 or more a player-second: send it as bytes), `outbound_heavy` (each player gets 32 KB a second or more: send only what changed and what they can see, with `stateSyncEnabled` and `stateView`), `message_near_limit` (a message of 12 KB or more, near the 16 KB limit) `latest_only_available` (a type goes to each player 10 or more times a second, and 10% or more of it went to players whose connection was backed up: send it with `delivery: "latest_only"`) and `input_frequent` (players' games send 15 or more messages a second each: unless the game needs every one, send input when it changes and positions with `delivery: "latest_only"`). Messages inside a combined message (the SDK's `sendCombiningEnabled`) count one by one in `message_types`, and once in `message_count`. Rooms on your own server aren't counted. `schedules`: the live version's schedules (see "Schedules" in the README), read within a minute of it going live, each with `schedule_name`, `cron` (UTC), `version_id`, `next_run_at` and `last_run_at` (`null` until it first runs); `[]` when it has none or players can't play the game. For games whose own game server runs on Zaisma (rooms on `dedicated_server`, or any requests or schedules), each day's `game_server` has `call_count` (calls from its rooms), `request_count` (requests to `onRequest`, see "Requests to your game server" in the README), `scheduled_run_count` (runs of `onSchedule`), `crash_count` (a handler threw; that call, request or run is lost), `stopped_count` (ran on too long, like an endless loop; the match froze about 2 seconds, or the request or run failed) and `ended_match_count` (stopped twice, 20 of its calls in a minute went past their CPU: 50 ms, or 50 ms for each tick a call carries, or 5 restarts for memory within 5 minutes), `memory_restart_count` (it went over its 128 MB of memory and started again, empty) `largest_state_size_bytes` (the biggest a real-time room's state was as it saved, as JSON) `slowest_call_cpu_duration_ms` (the most CPU one of its rooms' calls took against its 50 ms, per tick for a call carrying several; starts aren't counted) and `slowest_call_cpu_pct` (the same as a share of that 50 ms, 0 to 100: 100 when it took all of it or more; the day's average call is `game_server_cpu_duration_sec` over `call_count`); `game_server_cpu` sums the period up against the CPU: `maximum_call_cpu_duration_ms` (50), `warning_call_cpu_duration_ms` (40, 80% of it), `slowest_call_cpu_duration_ms` and `slowest_call_cpu_pct`; `game_server_memory` sums the period up: `maximum_memory_size_bytes` (128 MB), `maximum_room_count_per_copy` (how many rooms share that, by the live version's `maximumRoomCountPerCopy`; `null` until one of its rooms has started), `memory_restart_count` and `largest_state_size_bytes`. Cloudflare shows Zaisma no copy's memory, so the state is the part it can count: what the game server keeps outside it comes on top, and play-locally's bench measures all of it (`peak_memory_size_bytes`, README, "Play it on your own computer"). `game_server_errors` lists the 20 most recent distinct errors: `kind`, `message` with the file and line it came from (a game server that didn't start says why, like an option it doesn't take, with the ones it does, or a cron that doesn't read; a run's error starts with its schedule's name), `occurrence_count`, `version_id`, `first_at` and `last_at`. A restart for memory is one error a version, its `occurrence_count` counting every one after (`kind` `stopped`, its message saying the limit and the usual causes); a room that restarts for memory 3 times within 5 minutes adds one more, saying to roll back, and each is told once a version as a `game_server_error_found` event and an inbox notice. CPU goes the same way: calls that take 80% or more of their 50 ms make one error a version (its `occurrence_count` counting each such call), and a room that ends its match because 20 of its calls within a minute went past it adds one more, saying to roll back. Other games get `game_server: null`, `game_server_errors: []` and `game_server_memory: null`. `over_limit_saves`: players whose cloud save went past the 5 MB a save holds, by version, the 10 with the newest reports first, each `version_id`, `player_count` (signed-in players, each once), `largest_save_size_bytes`, `biggest_stored_items` (the largest save's 10 biggest localStorage keys, IndexedDB stores and engine files, biggest first, each `storage_kind` `local_storage` or `indexeddb`, `name` (the key, or the database), `store_name` (`null` for a key), `file_path` (one file in an engine's file system, like Godot's `/userfs`, counted inside its store; `null` otherwise) and `size_bytes`), `first_at` and `last_at`; kept 90 days after the last report (see "Limits" under Cloud saves). `room_reliability`: how playing in the game's Zaisma rooms went for its players over the period (see Room reliability below). |
| `GET /games/:slug/history` | What happened to the game in `events`, newest first, up to 100: `description`, `version_id`, `subject_name` (what it was done to, like a secret's name), `done_by` (`you`, `api_key`, `ai` or `zaisma`), `api_key_name`, where it came from (`device`, `network_name`, `city_name`, `region_name`, `country_code`, `connection_address`: kept 90 days, and `null` with Keep where my account is used from off, except that uploads keep their address 90 days either way), `is_new_place` (a key's first change from a network and country it hadn't been used from), `occurrence_count` (SQL writes, imports, exports and save reads and changes from one key within the hour fold into one event), `happened_at`, `last_happened_at` and, for a hold, rejection or takedown, its `review_reason` (otherwise `null`). Besides uploads, scans and publishes it holds database writes, imports, exports and restores (a restore's `subject_name` is the time it went back to; an undo's, the restore it undid), a re-upload of the game by another developer that Zaisma stopped (its `subject_name` is their username; you also get an email), save reads and changes, secrets and tester links; a key that isn't limited to some games also sees your webhooks and sign-in apps. |
| `GET /games/:slug/qr-code?room_code=` | The game's link as a QR code: `link_url` (the game page, or with `room_code` a room in it) and `qr_code_svg`, an SVG document, black on white with its margin, to save as a `.svg` file or turn into a PNG at any size for posters, booths and trailers. The dashboard has it under Details with SVG and PNG downloads, and players get the same code from Share on the game page. `room_code` that isn't a room's code answers `bad_room_code`. |

### Alerts

`alerts` on each game in `GET /games`, and beside the game in `GET /games/:slug`: what needs your attention in it, most urgent first, `[]` when nothing does. The developer home on zaisma.com/dashboard shows the same list on each game's card, and each game's Overview above everything else. Each is `{"kind", "message", "fix", "message_for_people", "version_id"}`, with `message_for_people` the words the dashboard shows and `version_id` naming the version it's about (`null` when it's about the whole game):

- `game_removed`: Zaisma took the game down; `message` and `fix` are its `review_reason`'s.
- `game_waiting_to_erase`: the developer deleted the game: it's off for every player and erased at `erases_at`, unless `bring_back_game` brings it back first.
- `game_held`: players can't open the game while Zaisma checks it; likewise.
- `game_blocked_in_country`: players in one country can't open the game, on a notice under that country's law, and everyone else still can; one alert for each country in `country_blocks`, with its message and fix.
- `version_rejected`: the newest version was rejected. `GET /games/:slug/versions/:id` has its `findings`.
- `version_held`: a version is waiting for a person at Zaisma (or a player report paused it), usually decided within a day. One alert per held version.
- `link_flagged`: one of the game's registered links opens for nobody, since Cloudflare lists its site for malware or phishing. One alert per link; its `fix` is the link's `review_reason`'s.
- `hosting_paused`: the game's hosting is paused this month (see Hosting and credit), with why: its free hosting is used and it has no budget (back on the 1st, UTC), its budget is used, your credit ran out, it has no real players and games with none used their share of free hosting (back once real players play it, or on the 1st), or Zaisma's free hosting for the month ended. What stops, and how running matches get their hour to finish, is under The pause in Hosting and credit; matches take no new players during that hour. The `fix` says what starts it again.
- `free_rooms_stopped`: Zaisma's free room time for the month is used up across all games, and the game has no budget with credit: no new rooms or connections between players start until the 1st (UTC), and its database and game server requests go on (see The stop on free rooms, under Hosting and credit).
- `second_free_allowance_started`: the game filled its free hosting for the first time, so it has a second free allowance this month, once.
- `database_full`: the game's storage (its database and kept rooms) reached the 10 GB a game can keep, so the database can change and delete rows but not grow, and no more rooms can be kept.
- `game_server_memory_loop`: a room of the live version keeps going over its memory; at 5 times in 5 minutes it ends its match. Roll back, then publish a fix.
- `match_ended_over_cpu`: a room of the live version ended its match because its game server's calls ran past their CPU. Roll back, then publish a fix.
- `hosting_nearly_paused`: 80% of the month's free hosting is used, and the game can't go on past it: it has no budget, or it has one but there's no credit to spend (a balance of 0).
- `hosting_budget_nearly_used`: 80% of the game's monthly budget is used.
- `credit_low`: your credit is under 20% of what there was right after your last top-up (`is_credit_low` in `GET /credit`), on each game with a budget, until the next top-up: add credit.
- `database_nearly_full`: the game's storage is 80% of the 10 GB a game can keep.

A heads-up is never given alongside its own paused or full kind.
- `player_erase_failed`: Zaisma couldn't erase players who deleted their accounts from the game database (a foreign key refused it, say) after trying on the webhook schedule. `message` gives the newest failure and `fix` up to 5 player IDs to erase with `POST /games/:slug/database/erase-player` once it's fixed. It goes after 30 days.
- `game_server_memory_restarted`: the live version's game server went over its memory and started again, its rooms carrying on from their last state.
- `game_server_cpu_near`: the live version's game server came near or past its CPU (80% of it or more). `message` is the game server error's own, with how many calls came that close and when last.
  The four about a game server's CPU and memory (these two, `game_server_memory_loop` and `match_ended_over_cpu`) come from `get_stats`' `game_server_errors`, so each reaches your webhooks once a version as `game_server_error_found` (past a day's most errors too) and your inbox, never as `alert_raised`. A new version starts fresh.
- `saves_over_limit`: players' cloud saves on the live version went past the 5 MB a save holds, so their progress stays only in that browser (see "Limits" under Cloud saves). `message` says how many and the largest; `get_stats`' `over_limit_saves` names what fills them. Raised once per version (an `alert_raised` event and your inbox); after that only the count grows.
- `browsers_closing_game`, `slows_over_time`, `slow_on_devices`, `version_got_worse`: the live version goes wrong on players' devices. `message` says what happened, on what, what was growing and what usually causes it; `fix` names the calls. When each is raised is under "When a game goes wrong on players' devices". Each reaches your inbox and your webhooks (`alert_raised`) once a version.
- `closed_to_children`: a person at Zaisma closed the game to children under 13; everyone else can still play it.
- `reports_open`: player reports from the last 90 days waiting for Zaisma, counted as `GET /games/:slug/reports` counts them.
- `phone_cant_reach`: the live version's start in Chrome found actions on `@zaisma/input` that nothing on a phone presses: its `performance_check` note of the same code. Zaisma tells this here and on the version, never over the game while it's played.
- `controller_cant_reach`: the same for a controller.
- `square_cover_missing`: the game is listed with no square cover, the picture Browse, and home's rows on a phone, show it by, so its wide cover shows there small. Add one (`kind=square`), or key art and a logo for Zaisma to make it from.

New kinds can be added, so show the `message` of one you don't know.

### What's on at Zaisma

`GET /whats-on` (MCP `get_whats_on`): what the home's window shows right now, the same for everyone. `event` is the event running, or null. `cards` holds up to 3 cards, Zaisma's own first, each with `card_kind` (`game`, `event` for an event's poster, `news` for news for players), `slug` (null unless a game), `title`, `cover_url`, `link_url`, `update_name` (a big update's, when it has a page: `cover_url` is then its art) and `tag` (`Pick`, `Jam winner`, `Updated`, `New`, `Trending`, `News` or null); while there are games, at least one card is a game. It fills itself from new games, big updates and what's trending, and changes each week.

### The weekly jam

A new theme every Monday at 00:00 UTC: a kind of game players already know (a tycoon, a parkour game, a survival sandbox), wide enough for every entry to be its own. Each jam has a make week, then a play week in which players' counted play time in its entries decides it (checked plays only; your own and tester plays never count), then a winners week: its three winners show in What's on on Zaisma's home (tagged `Jam winner`), their developers get a badge on their profile, the game's page shows the win, and zaisma.com/jams keeps every jam for good.

`GET /jams` (MCP `get_jams`): `open_jam` (open for entries), `playing_jam` and `winners_jam` (null before there's one), each with `jam_number`, `title` (its own name, like Overnight Success), `theme`, `theme_summary`, `jam_status` (`making`, `playing`, `winners` or `over`), `make_starts_at`, `make_ends_at`, `play_ends_at`, `winners_end_at`, `page_url`, `entry_count` and `winners` (`place_number`, `slug`, `title`, `play_duration_min`; empty until the play week ends).

`PUT /games/:slug/jam-entry` (MCP `enter_jam`) enters the game in the open jam and answers its `jam_entry` (`jam_number`, `title`, `theme`, `entered_at`, `make_ends_at`), also on `get_game`. Entries are new games: one that first goes live during the make week counts, so a draft can enter and go live by `make_ends_at`; one that went live earlier is refused with `game_not_new_for_jam`, and a game enters one jam (`game_in_other_jam`). Entering again changes nothing. `DELETE /games/:slug/jam-entry` (MCP `leave_jam`) takes it out while the make week runs and answers `left_jam_number`; after it, `jam_entries_closed`.

### Bring Your Game

Zaisma's showcase of games already made, Dec 19, 2026 to Jan 3, 2027 (UTC), beside the weekly jams: any theme, any engine, any finished game. The entry most players come back to wins: a player counts once, when their play counts on a second day of the showcase, with an account or as a guest (checked plays only; your own and tester plays never count, nor plays from cloud networks). The winner gets a week in the big spot on Zaisma's home, a post on Zaisma's socials and a badge on its page and its developer's profile. zaisma.com/bring-your-game lists the entries.

`GET /showcase` (MCP `get_showcase`): `showcase`, with `showcase_slug`, `title`, `showcase_status` (`upcoming`, `running`, `winner` or `over`), `opens_at`, `closes_at`, `winner_ends_at`, `page_url`, `entry_count` and `winner` (`slug`, `title`, `returned_player_count`, or null).

`PUT /games/:slug/showcase-entry` (MCP `enter_showcase`) enters the game, before it opens too, and answers its `showcase_entry` (`showcase_slug`, `title`, `entered_at`, `closes_at`), also on `get_game`. An entry counts while it's live and listed with a version on Zaisma and shown in Zaisma's lists; players before it entered count too. A game from another jam can enter where that jam's rules let it. Entering again changes nothing; `showcase_closed` after it closes. `DELETE /games/:slug/showcase-entry` (MCP `leave_showcase`) takes it out until it closes and answers `left_showcase_slug` (`no_showcase_entry` when it isn't in).

### Who's playing on Zaisma

`GET /playing-now` (MCP `get_playing_now`), also public at `zaisma.com/api/playing-now` with no key: `playing_now_player_count`, everyone playing on Zaisma right now, the total of every game's playing-now count; and `busiest_games`, the busiest listed games by play count alone, each with `slug`, `title`, `cover_url` and `playing_now_player_count` (null below 3 players).

### Whether Zaisma is up

`GET /status` (MCP `get_status`), also public at `zaisma.com/api/status` with no key, and drawn at `zaisma.com/status`. Call it first when a game can't reach rooms or an upload fails: it says whether it's Zaisma.

- `service_status`: `up` (every part is up), `down` (at least one is) or `not_checked` (none is down, but one hasn't been checked in the last 5 minutes); `checked_at`, when the newest check ran.
- `services`: each part, by `service_name`: `site` (zaisma.com's pages), `game_files` (games' own files, on the game domain), `rooms`, `sign_in` and `developer_api` (this API and the MCP). Each has its own `service_status`, `checked_at`, `answer_duration_ms` (its last answer, timed from inside Cloudflare; `null` when it didn't answer), `down_since_at` (`null` while it's up), `uptime_pct` (the share of its checks over the last 90 days that passed) and `days`, each day it was checked, oldest first: `date`, `uptime_pct` and `failed_check_count`.
- `incidents`: every stretch a part was down in the last 90 days, newest first, up to 50: `service_name`, `started_at`, `ended_at` (`null` while it's still down) and `duration_min`.
- `room_reliability`: how playing in rooms went across every game over the last 7 days (`period_duration_days` and the counts of a game's own `room_reliability`, see Room reliability). `null` until Zaisma publishes it.

Each part is checked once a minute by another part of Zaisma, so a part never vouches for itself. A part is `down` after two failed checks in a row, a minute apart, and `up` again at its next passing check. The checks run inside Cloudflare: when this call itself doesn't answer, Zaisma is down.

### Play stats

`play_stats` in the stats answer, counted by the game page with no code in the game. These are **counted plays**, Zaisma's official numbers: a play counts once the game has been on screen for a minute, in a browser Cloudflare's invisible check says is real (each check works once, and time can't be claimed faster than it passes). They're also what Popular and Trending use.

- **days:** per day (UTC `date`), `play_count`, `player_count` (browsers with a counted play that day), `new_player_count` (browsers with their first counted play) and `play_duration_min` (time on screen in counted plays), plus `started_play_count`: every play started, counted or not.
- **play_count**, **started_play_count**, **new_player_count** and **play_duration_min** over the period, and **average_play_duration_min** per counted play. **first_counted_play_date:** the day of the game's first counted play ever, whatever the period; `null` before any.
- **came_back:** `after_1_day`, `after_7_days` and `after_30_days`, each `{"returned_pct", "returned_player_count", "new_player_count"}`: of the new players in the 30 days before, how many played again that many days after their first play. Only days that are over count, so `returned_pct` is `null` until there are some.

A player is a browser: one person on two devices counts twice, and clearing the browser makes them new. Plays through tester and preview links, and your own while signed in, aren't counted. We keep only counts: nothing that says who played. Faking plays breaks the content rules: it takes a game off Popular, Trending and New, and doing it again can get the game taken down.

`performance` in the stats answer says how the game runs on players' devices, measured in their browsers by a small script Zaisma adds to the game's pages at its public address, with no code in the game. Only you and your AI see it: never the game page, the shelves or the ranking. It's `null` when `performance_measuring_enabled` is off.

- **version_totals:** each version played in the period, every device together, newest first.
- **device_totals:** the newest version played in the period, by `browser_name`, `os_name` (read from the browser's user agent, which isn't kept), `device_kind` (`computer`, `phone` or `tablet`, as the game page tells them apart) and `graphics_family` (the graphics chip's maker, read in the game's frame so the chip's own name never leaves it; `unknown` when the browser hides it), most plays first. Groups under 20 plays fold into one last row whose four are all `other`, so a rare device can't single out a player.

Each row has `version_id`, `play_count` and:

- **median_loading_duration_sec**, **slow_tenth_loading_duration_sec:** from the game's page opening to its first draw on a canvas in the page, the same first draw the Chrome check measures (`performance_check.loading_duration_sec` on a version): half the plays drew within the median, and the slowest tenth took the slow tenth or longer. `null` when none drew.
- **median_frames_per_sec**, **low_tenth_frames_per_sec:** frame rates of the seconds the game was on screen, counted from its own `requestAnimationFrame` frames, so a game that draws from a worker (OffscreenCanvas) or never asks for frames isn't measured (`is_measured: false`, and these are `null`). They're given as the band they fall in (15, 25, 30, 45, 60, 90 or 120; below 15, the rate itself): 60 means 60 to 89, since frame rates gather at screens' refresh rates.
- **long_frames_per_min:** frames of 50 ms or longer, stutter a player feels, a minute of measured play.
- **crashed_play_pct**, and crashed plays by what happened first, each play counted once: **error_stop_count** (an uncaught error after which the game asked for no frame for 5 seconds while on screen), **context_lost_count** (a WebGL context on a canvas in the page was lost while on screen, and the game didn't lose it itself with `WEBGL_lose_context`), **stopped_responding_count** (the game's frame stopped answering for 15 seconds while on screen: frozen or crashed) and **closed_by_browser_count** (the browser closed the page mid-play; see "When a game goes wrong on players' devices").
- **median_peak_memory_size_bytes:** the most memory a play used by the time it was first reported, usually its first minute: the JavaScript heap where the browser tells it (Chrome and Edge) plus WebAssembly memory. `null` when no browser told it.

Plays are measured with the same Cloudflare check as counted plays, so faked ones can't skew them: a play's numbers come only with its check's ticket, its load time and crash count once, and it can't report more play than it has been open. Plays through tester and preview links and your own never enter players' `performance` totals. Numbers are kept as totals a day per version and device group, never per play or player.

`own_performance` in the stats answer measures your own plays, your preview links and your tester links — apart from players' `performance` totals and shown only to you, with no 20-play floor. Each row in `rows` covers a `(version_id, audience_kind, browser_name, os_name, device_kind, graphics_family)` group (`audience_kind` is `developer`, `tester`, `preview` or `invited`, an account you invited), with the same loading, frame rate, stutter, crash and memory numbers plus engine frame-split averages when the game runs on `@zaisma/engine`: `graphics_kind`, `engine_version`, `average_picture_scale_pct`, `smallest_picture_scale_pct`, `average_processor_duration_ms`, `average_graphics_duration_ms`, `world_graphics_duration_ms`, `lighting_graphics_duration_ms`, `finishing_graphics_duration_ms`, `game_own_duration_ms`, `worst_freeze_ms`, `worst_freeze_cause`, `slowest_part` and `memory_clean_ups_per_min` (`null` when not measured).

### When a game goes wrong on players' devices

A phone's browser closes a page that holds too much memory: Safari reloads it and the player is back on the game's page. `performance` counts those apart, says whether the game gets worse as it's played, and names what it kept piling up, for players' plays and your own testing alike.

- **`closed_by_browser_count`:** plays the browser closed, seen as the same tab opening again within seconds of its last word in the middle of play. A player's own reload, leaving, closing the tab or a phone clearing a tab in the background isn't one. Browsers never say why: memory is by far the likeliest, and that's all Zaisma claims.
- **`play_changes`:** plays that lasted 5, 10, 20 and 40 minutes, their first third against their last: `early_frames_per_sec`, `late_frames_per_sec`, long frames a minute, and `slowed_play_count`, the plays clearly worse late than early and still getting worse. A game that only moved somewhere heavier isn't one.
- **`growing_things`:** what the game made and never let go of, on average over the plays it kept growing in: `textures`, `mesh_buffers`, `canvases`, `pictures`, `sounds`, `sound_nodes`, `page_elements`, `timers`, `script_memory` (Chrome and Edge) and `webassembly_memory` (a Unity, Godot or Unreal game's own). Counted in the game's page whatever its engine, with no code in the game. Canvases, sounds and script memory are read right after the browser clears up what was dropped, so throwaway ones never look like growth. `closed_play_count` is how many of those plays the browser closed.
- **`script_errors`:** errors the game didn't catch and carried on after, by `error_name` and `error_place` (`js/world.js:120:9`). Their words are never kept from a player's play, since they can hold what a player typed.

You hear without looking. Once a version for each, in your inbox, as an alert and as an `alert_raised` webhook, with what happened, what was growing and what to do:

| Alert | When, for players' plays of the live version |
| --- | --- |
| `browsers_closing_game` | Browsers closed at least 5% of 10 or more plays (3 at least), or 2% once that's 20 plays |
| `slows_over_time` | At least 40% of 20 or more plays that reached the same mark had slowed by then, to 80% or less of their early frame rate together |
| `slow_on_devices` | Half of play is under 30 frames a second on a kind of device (a system, and on computers the graphics chip's maker) with 30 or more plays and a fifth of all of them |
| `version_got_worse` | On the kinds of device both were played on, 50 or more plays each, it crashes at least three times as often (and 5 points more), runs at three quarters of the frame rate or less, or takes half as long again to load (and 3 seconds more) than the version before. Roll back first |

In your own plays, tester and preview links one play is enough: the browser closed it, or it lasted 8 minutes and clearly slowed. `get_testing_play` then has `growing_things`, `kept_things` in each sample, and `kept_places`: where in your code the things still kept were made. A game that runs well hears nothing. `performance_measuring_enabled` off means none of this is measured.

To find it before players do, play it long on your own computer ("Play it long before publishing", below).

### Where players stop

`play_measures` in the stats answer follows visits from the game's page to the moment they end, with no code in the game, in two halves of the same shape: `player` (players' visits, robots left out) and `testing` (your own plays, tester and preview links, and accounts you invited). Only totals a day are kept: nothing says who a visit was, or joins one of its moments to another. Counted from Dec 2026.

- **`steps`:** how many visits got as far as each: `page_opened`, `play_pressed`, `game_drawn` (`null` while `performance_measuring_enabled` is off), `one_minute_played` and `ten_minutes_played`, time counted with the tab in front. The biggest fall from one to the next is where to look first.
- **`splits`:** the same steps by `device_kind`, by `arrival_source` (where the visit came from) and by `room_link` (a friend's link or the game's page). A part shows once it has 20 visits.
- **`ends`:** what was happening as visits ended, by `end_moment`: `before_play`, `loading`, `joining_room`, `playing`, `reconnecting`, `game_stopped` (it crashed or stopped answering) or `closed_by_browser` (the browser closed the page, most often for memory). Leaving while loading, joining or reconnecting is a problem, not a choice.
- **`play_lengths`** and **`median_play_duration_sec`:** how long visits last: how many were still playing at each length.
- **`milestones`:** the moments your game names, each with how many visits reached it, the play time it took, and `last_reached_play_count`, the visits that ended there:

  ```js
  Zaisma.milestones.reach("first_shop_built");
  ```

  A name is lowercase `snake_case`, up to 40 characters, and counts once a visit. Name the moments a player should reach, in the order they do; up to 100 different ones count in a day. Never put anything about the player in a name.
- **`joins`:** how long joining a room takes, from the game's call to the room's first state, and what it waits for: `browser_check`, `player_pass`, `room_search`, `connection`, `room_answer`, and `game_busy`, the time the game held the browser up meanwhile by loading or building its world, taken out of the others. `slow_join_count` on a step counts the joins over 3 seconds that waited longest for it. The room opens while the check and the pass are still on their way, so `connection` is what's left of that once they're in: in a new room, mostly its game server starting (its files loading, and `prepareCopy`). A slow `game_busy` is fixed in the game (build the world in pieces), a slow `room_answer` in `onJoin`. Join first thing and build the world while the join goes on: a game that waits for its room before it builds adds the two together. Tester links and your own plays wait for no browser check.

Plays in testing are also kept one at a time, for 90 days: your testers are told before they play.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/testing-plays?cursor=` | `list_testing_plays`: newest first, 50 at a time (`next_cursor` continues): `testing_plays`, each with its version, device, length, `end_moment`, loading and join times, frame rate, freezes, lost connections and errors. |
| `GET /games/:slug/testing-plays/:testing_play_id` | `get_testing_play`: one play from start to end: its `events` in order, a sample of how it ran every half minute in `samples` (with what it held then, `kept_things`), `play_change`, `growing_things`, and `kept_places`, where in the code what it still held was made. |

### Beside the days before

`period_totals` in the stats answer: players' headline numbers over the period (`now`) and over the same number of days before it (`before`): `page_opened_count`, `play_pressed_count`, `pressed_play_pct`, `saw_game_pct`, `minute_played_pct`, `slow_join_pct`, `drops_per_hour`, `smooth_play_pct`, `median_ping_duration_ms` and `average_frames_per_sec`. A number is `null` with too little behind it to say.

### Play quality

`play_quality` in the stats answer, `player` and `testing` apart: how online play feels to the game's players, counted in their own browsers on the game's Zaisma page with no code in the game. Only totals a day are kept, with no player IDs. Counted from Dec 2026. Start with these two:

- **`smooth_play_pct`:** of the visits long enough in rooms to say (`judged_play_count`: 30 seconds, or a dropped connection; one that goes on after its tab was hidden counts again), the share that felt smooth. `smooth_play_devices` gives the same for computers, phones and tablets, and `smooth_play_days` day by day, to see whether a change helped.
- **`faults`:** what kept the rest from it, the most visits first, one fault a visit, each with a `message` (what players saw, and what's likely behind it) and a `fix`. The `fault_kind`s, in the order that names a visit's, with the names in code their fixes speak of:
  - `dropped`: their connection was gone for over a second, or never came back. Leaving the tab doesn't count.
  - `room_paused`, `network_froze`, `game_froze`: everything stood still for over a second in all, or over 0.5% of the visit: the room's doing, the line's, or the game's own. A room pauses while a handler awaits the database, `onMessage`, `onJoin` and `onTick` alike: `room.startTask` waits beside the match instead. Heavy first work goes in `prepareCopy`.
  - `pulled_back`: their own character was put back from where they had it over once a minute. A step that uses `Math.random` or `Date.now` differs between the browser and the game server.
  - `things_jumped`: things the game shares jumped, or stood still while the room moved them on, over twice a minute. A thing put elsewhere on purpose calls `teleport()`; with too much to say, `entitySendInterval` says far ones less often and `maximumSnapshotSizeBytes` lets a snapshot hold more.
  - `shown_late`: everyone else was drawn over 300 ms late, half the time or more.

A game that shares its things through the online core (`@zaisma/net`, `is_feel_measured`), on Zaisma's rooms or on your own server, also gets what's behind the last three:

- **`pull_backs_per_min` and `pull_backs`:** how often a player's own character was put back by 15 cm or more, by `pull_back_cause`: `steps_differ` (the browser and the game server worked out the same move differently: the game's own code), `late_input`, `bumped`, `room_paused`, `game_busy`.
- **`shared_things`:** every kind of thing the game shares by its `thing_name` (what you call it, or `player` and `bot`), with `jump_count`, `standstill_count` and `faults_per_hour`. `connection_jump_count` and `connection_standstill_count` are the part of each that came right after the player's connection lost or held up what the room sent (from `@zaisma/net` 3.9); the rest are the game's own to fix. What a game draws only for looks on each screen is no fault and isn't counted.
- **`median_others_behind_duration_ms`:** how far behind the room everyone else is drawn, and `room_pause_count`, times the room itself stood still.

The numbers under them, for every game:

- **Ping:** `median_ping_duration_ms` and `p95_ping_duration_ms`, there and back to the room, and `median_jitter_duration_ms` and `p95_jitter_duration_ms`, how much it moves from one to the next.
- **Freezes:** `network_freezes_per_min`, times what the room sends came over 250 ms later than usual, and `game_busy_freezes_per_min`, the same while the game held the browser up. A lost packet shows as a freeze: a browser never counts packets itself. So does a connection that went quiet and then spoke again; one that was replaced is a drop.
- **`backed_up_pct`:** the share of time what the game sends was waiting for the line. Anything that stays over 1% means the game sends more than its players' lines take.
- **`drops`:** every `drop_cause` with its `drop_count`, `quick_comeback_count` (back within a second), `not_back_count` (left before it was back) and `average_comeback_duration_ms`. The first cause that fits names a drop: `device_slept` (switched away, locked, lid closed), `network_lost` (the device said it was offline), `network_changed` (Wi-Fi to mobile), `game_busy` (the game held the browser up for over a second and a half: yours to fix), `room_restarted`, `room_busy` (the room had more to do than it could take), `weak_network` (quiet, slow or stopping just before) and `connection_cut` (nothing else seen). `drops_per_hour` is all of them by time played.
- **`splits`:** the same numbers by `device_kind` and `transport`. A part shows once it has 20 visits.

### Frame costs

`frame_costs` in the stats answer, `player` and `testing` apart: what each part of a frame takes on players' own machines, for a game drawn with Zaisma's engine. The engine times its frames, the game page averages them over the visit, and only totals a day are kept. Counted from Dec 2026.

- **`parts`:** each `part_name` on a `part_side` (`processor`, `graphics_card` where the device times it, `screen`: one frame to the next). `whole_frame` is what a side's other parts add up to. The rest are `drawing` (the engine), `lighting_and_shadows`, `effects`, `physics`, `network`, `world`, `effects_and_finishing`, `game_own` (your own code), any other piece by its name, `other_pieces` and `other`. `average_duration_ms` is over every visit; `slow_tenth_duration_ms` is the slowest tenth of the visits the part is in.
- **`devices`:** the same by `device_kind`, once a device has 20 visits.
- **`engine_versions`:** each release of the engine against the one before it, on the same kind of device and graphics in the same game, with `change_pct` (negative is faster). `compared_engine_version` is `null` when too few machines played both.

### Server costs

`server_costs` in the stats answer: what the game's hosting costs for each hour a player plays, and where it goes.

- **`expected_month_used_pct`:** how much of its free hosting the game is on pace to use this month, by its last 7 days. Over 100 runs out before the month does. `free_player_hour_count` is how many hours of play a free month covers at that cost.
- **`game_server_cpu_sec_per_player_hour`:** Cloudflare's own count of the live rooms.
- **`parts`:** the game server's CPU by piece (`part_name`, or `game_own` for your own code): `cpu_pct`, `cpu_sec_per_player_hour` and `memory_size_bytes`. A live game server can't time its own calls, so `play-locally` measures the split while you play, and `zaisma upload` sends it with the version when you upload from the same folder within 30 days (`split_measured_at`). Play it as your players do, with as many in a room: the shares are what's measured on your computer, the CPU they're put on is the live rooms'.

A piece's maker reads what it costs across games as `piece_cost` on `GET /pieces/:piece_name`.

### Room reliability

`room_reliability` in the stats answer: how playing in the game's Zaisma rooms went for its players, counted in the rooms and timed in players' browsers, with no code in the game. Kept by the hour for 90 days.

- **`reliability_pct`** is the one number: of every try to play in a room, the share that got in and stayed clean. A try is a join that landed (`stay_count`: each starts a player's stay in a room, and a player back after a drop is the same stay) or one that should have and didn't (`failed_join_count`). A stay is troubled (`troubled_stay_count`, each stay once) when its join took over 3 seconds or a second try, a drop was felt for over a second, or the room rewound. `null` with no tries.
- **Joins:** `join_success_pct`, `slow_join_count` (over 3 seconds from the game's call to the room's welcome) and `average_join_duration_ms`. A join a rule turned down and said why (a full room, an ended match, a closed room, a kept-out player) is in `refused_join_count`: it isn't a failure and doesn't lower the number.
- **Drops:** `drop_count` (a connection that went while playing; leaving, a kick and a match ending aren't drops), `quick_comeback_count` (back within a second: the player felt nothing), `slow_comeback_count`, `drop_not_resumed_count` (nobody back within a minute), `quick_comeback_pct` and `average_comeback_duration_ms`.
- **Rewinds and restarts:** `rewind_count` (a room started again from a copy older than the moment it stopped, so the match jumped back), `rewound_duration_ms` (the play lost, added up), `rewound_player_count`, `room_restart_count`, `copy_loss_count` with `average_copy_loss_pause_duration_ms` (a room that lost its copy of the game's own game server and carried on with a fresh one; the logs' `copy_restart` says each one's cause) and `version_switch_count`.
- **Where it goes wrong:** `join_sources`, the same counts by the way in and where the game was playing, the busiest first, each `join_source` (`friend_status`, `invite`, `room_link`, `room_list`, `quick_join`, `new_room`, `own_code`, `room_move`, or `unknown` from an older copy of the SDK), `page_kind` (`public`, `private`, `own_play` (you or an invited account, on a game that's out), `tester_link`, `preview`, `off_zaisma`, `unknown`), `stay_count`, `troubled_stay_count`, `failed_join_count`, `refused_join_count` and `drop_count`; and `join_failures`, every join that didn't land by its room error code, the most frequent first, each `error_code`, `is_failure`, `is_room_reached` (`false`: Zaisma's rooms turned the connection away before any room heard it) and `failure_count`.

What lowers it and what to do: a rewind is a second or so, unless the game server sets a longer `stateSaveIntervalSec` or its state is big; a copy lost for memory or CPU is the game server's to fix (`game_server_memory`, `game_server_cpu`); slow joins usually mean a heavy `onJoin` or a big first state. Failed joins with `is_room_reached` `false` and drops with quick comebacks are Zaisma's side. A failed join with the code `link_not_used` is the game's: the player's link named a room, and the game joined a room code of its own without trying it. Call `joinRoom()` with no `roomCode` when the game starts, or join `Zaisma.rooms.linkedRoomCode`.

Rooms on your own server aren't counted here: the Node runner counts the same joins, failed joins, drops and comebacks, and prints a line to its own log once a minute when any happened. The local bench answers them as `room_reliability` (`GET /bench/api`).

### Export everything

| Call | What it does |
| --- | --- |
| `GET /games/:slug/export` | What an export of the whole game holds, in `export`: `download_url`, `command`, `version_count`, `withheld_version_count`, `image_count`, `withheld_image_count`, `shader_count`, `save_count`, `trailer_count`, `kept_room_count`, `purchase_count`, `feedback_count` and `files_size_bytes`. |
| `GET /games/:slug/export/download` | The export itself: a .zip (`application/zip`), made as it downloads. |

Everything about a game as one .zip, to keep, to move, or to run on your own server. Three ways in, one file: `export_game` answers `download_url`, a link your AI hands you that opens in your browser when you're signed in to Zaisma and for no one else (it doesn't expire); the game's dashboard has an Export everything button on its Details tab; and `npx @zaisma/cli export <slug>` saves it as a folder (The upload command, below). The key needs read access to the game, versions, stats, database, saves and purchases (`key_not_allowed` otherwise; a read key has it all). An account starts up to 2 exports a minute (`slow_down`). Each export is a line in the game's history ("Exported everything about the game"), with who made it and from where.

In the .zip:

- `README.txt`: what's where.
- `game.json`: the game (as `GET /games/:slug` answers it), its `images` (each with `file_path`, or `null` when it hasn't passed review), its `shaders` (each with `file_path`, or `null` when it hasn't passed its check, and what every pass's channels read), its `clip` and `trailer` (each with `file_path`, or `null` when it hasn't passed review or plays on YouTube), `testers`, `game_invites`, and `secrets`: their names and when each was set, never their values.
- `versions.json`: every version Zaisma keeps, with its patch notes, review status and findings, as `GET /games/:slug` answers them without the preview links; `folder_path` is where its files are, or `null` for a version that's still being scanned, held or rejected. Those carry no files, so nothing unscanned or held leaves through an export.
- `versions/<version_id>/…`: each version's files, as they were uploaded.
- `images/<kind>-<image_id>.png` (or `.jpg`, `.webp`): the cover, square cover and gallery pictures that passed review.
- `trailer/trailer.mp4`: the uploaded trailer that passed review. A YouTube one is its `youtube_url` in `game.json`.
- `clip/clip.mp4` and `clip/still.jpg`: the clip its links play and its still, when it has one.
- `shaders/<screen>-<shader_id>.glsl`: each shader that passed its check, with its buffer passes beside it as `<screen>-<shader_id>.buffer-a.glsl` to `.buffer-d.glsl`.
- `database.sql`: the game database as SQLite's SQL dump, the same text `export_database` answers part by part. `zaisma export` also makes it `database.sqlite`, the file the Node runner takes as `--database-file`.
- `saves.jsonl`: every player's cloud save, one JSON object a line, as `get_save` answers it (`player_id`, `sha256`, `size_bytes`, `saved_at`, `changed_by_kind`, `save_copy_count`, `version_id`, `local_storage_items`, `indexeddb_databases`).
- `kept-rooms.json`: the game's kept rooms, as `GET /games/:slug/kept-rooms` answers them, and `kept-rooms/<room_code>.json`, each one's world: `state` (what the game server last saved; what JSON can't hold is tagged `{"$stored": kind, …}`), `saved_at`, `version_id`, `name`, `labels`, `setup_data`, `is_listed`, `is_open`, `friend_joins_enabled`, `ends_at` and `kept_out` (the players kept out of it, by player ID). A world waiting to be erased is in it too. What Zaisma keeps about a room's players (their blocks, friendships and chat settings) isn't.
- `items.json` and `purchases.jsonl`: the items and settings as `list_items` answers them, and every purchase and grant, one JSON object a line, as `list_purchases` answers it, newest first. `receipt` is `null` where it couldn't be signed as the export was made.
- `feedback.jsonl` and `feedback/<feedback_id>/…`: every piece of player feedback Zaisma keeps (180 days), one JSON object a line, as `get_feedback` answers it, with `picture_path` beside each `picture_url`, and its pictures. Never who sent it.
- `notices.json`: the updates and events the game sent its followers, never who got them. `room-messages.json`: the scheduled room messages, as `list_room_messages` answers them.
- `logs.jsonl`: what the game server printed on Zaisma in the last 30 days, one JSON object a line, as `get_logs` answers it, newest log files first, up to 5,000 log files. `LOGS-CUT.txt` is there when there were more; `get_logs` reads those.
- `stats.json`, `reports.json`, `history.json`: as `get_stats` (90 days), `get_reports` and `get_history` answer them.

A file or world that couldn't be read is named in `MISSING.txt` instead of breaking the download.

**Not in it:** files of versions, pictures and videos that haven't passed review; secrets' values; earlier copies of saves, and earlier points in time of the database and kept rooms; rooms that aren't kept, which end with their match; stats past 90 days and history past its newest events; and account-wide things (webhooks, sign-in apps, API keys, credit, pieces), which belong to the account, not the game. A banned developer still exports their games; a closed account's games can't be exported, so export them before closing it.

The files are stored as they are, not compressed, and zip64 records go in where a game needs them, so every unzip tool opens it.

## Hosting and credit

Everything a game runs on Zaisma's servers is on one meter per game, shown as a percentage of its free hosting for the month, never in dollars: its rooms, its game server, data Zaisma's relay sends its players, voice, its database, and requests, webhook events and schedule runs to its game server. Every game gets the same free hosting each calendar month (UTC), with no card: 8 friends playing a real-time game 2 hours every night use about a third of it; it covers about 1,300 player-hours of an 8-player real-time game at 60 ticks a second (over 300 players playing 4 hours a month), or about 2,500 player-hours of a 4-player turn-based game. A demo or a test never uses up another game's month. Free on purpose, for every game and off the meter: game files (downloads and storage, so a game never stops loading), cloud saves, accounts and sign-in, publishing and its reviews, spectators, and anything on your own servers (rooms, a relay, an API).

`hosting_use_this_month`, in `GET /games/:slug/stats` and `GET /games/:slug/database`:

- `free_used_pct`: how much of the month's free hosting is used, 0 to 100. `resets_on_date` is when it starts again.
- `shares`: what used it, each `{"kind", "share_pct"}` adding to 100, biggest first: `rooms`, `game_server`, `game_server_awake` (the time your game server's object is awake outside rooms: keeping who sits in which room, each room's copy and the playing count, and answering requests, schedule runs and webhook events, with the time of the pings your players' quick join measures), `relayed_data`, `voice` (voice Cloudflare's media server sent your players, `room.voice`), `database`, `requests` (requests, webhook events and schedule runs themselves), `page_previews` (Chrome drawing your AI's preview pictures, `preview_game_page`). `[]` before any use.
- `second_free_allowance_month_start_date`: the month the game had its second free allowance, the first time it filled its free hosting, or `null` until then. It comes once; that month `free_used_pct` counts both.
- `is_paused`, `paused_reason` (`free_used`, `budget_used`, `credit_used`, `no_real_players`, `free_hosting_ended` or `null`) and `paused_at`.
- `free_rooms_stopped_at`: when Zaisma's free room time for the month ran out across all games, for a game with no budget with credit; `null` otherwise. See the stop below.
- `monthly_budget_cents` and `spent_from_credit_cents`: the game's budget and what credit paid for it this month.
- **Where the hours went:** `play_hours`, this month's totals, never who: `total_duration_hours`, of it `new_player_duration_hours` and `returning_player_duration_hours`, and of it again `rented_network_duration_hours` and `other_network_duration_hours`, with `rented_share_used_pct`.
- **Real players go last:** traffic from rented-server networks has its own share of 10% of the game's free hosting and of its budget, counting only its own use, and everyone else plays from the rest, with no extra free time and no gap in the meter. On that share: anyone on a rented-server network without history, and anyone at all whose browser shows no input and no graphics chip. An account a week old, or that played before or bought something, and a browser that played this game before, play from the rest on any network. Past it those players get `rented_share_used` from rooms, requests and the relay, and in a match they get an hour; everyone else plays on. A game on its own server isn't on the meter, and never hears any of it.
- The counts behind it: `room_awake_duration_hours`, `room_connection_count`, `inbound_message_count`, `relayed_size_bytes`, `voice_size_bytes`, `game_server_cpu_duration_sec` (of it `startup_cpu_duration_sec`), `game_server_session_count`, `game_server_invocation_count` (calls into it as Cloudflare counts them: a real-time room's ticks, up to 30 to a call, each message, join, request, schedule run, webhook event and start; the stats' `call_count` is only its rooms' calls, for its health), `loaded_copy_count`, `outside_call_count`, `log_file_count`, `request_count`, `game_server_awake_duration_hours`, `awake_duration_hours` (the game server's object outside rooms and the database together), `database_call_count`, `written_row_count`, `read_row_count`, `bookkeeping_written_row_count` and `database_size_bytes`; and `room_play_duration_hours`, player time in rooms, a fact for tuning that isn't priced.

**A second free allowance, once.** The first time a game with real players fills its free hosting, it gets a second allowance free that month, so it doesn't stop before you can react: `second_free_allowance_started` tells you. A game with no real players doesn't get it yet, and doesn't lose it. A game with a budget isn't charged for it. From the next month it has one allowance again.

**Real players** are browsers with a counted play this month (a minute on screen from a browser Cloudflare checked, not your own), off cloud networks. Tester-link plays from checked browsers count here too, and never in your stats. A game needs at least 2, and more as it uses more: 8 friends clear it, and a full allowance takes about 17.

**Past the free hosting.** A game without a budget pauses at 100%. A game with one (`monthly_budget_cents` on `PATCH /games/:slug`, in cents: 5000 is $50) draws from your credit past it, never more than its budget in a month, at these prices:

- **Rooms:** $23.04 per 1,000 hours a room is awake (a ticking room all the while it ticks; a turn-based room for 10 seconds after each event, a move or its check on its players every 30 seconds, and asleep in between), $0.03 per million messages players send, $1.80 per million times a player connects, $0.60 per million times a room wakes on its own or is called by another of the game's rooms, and the rows Zaisma writes for it (its listing, saves and seats) at the database's price. The pings that find the closest room count here too, each as one such call with the moment it keeps Zaisma's echo awake: a player's game sends three to each part of the network that has rooms, once a session, and a new room six to thirty, once, to say where it runs.
- **Game server calls:** $1.20 per million calls into it: each message, join, request, schedule run, webhook event and start, and a real-time room's ticks, up to 30 to a call. A room at 10 ticks a second makes about $0.002 an hour of them, at 60 about $0.01, so tick only as fast as the game needs (`ticksPerSec`).
- **Game server:** $0.08 per 1,000 CPU-seconds wherever it runs (rooms, requests, schedule runs and webhooks), starting up included, counting only the time your code runs: its waits on the database, other servers (including reading their answers) and its own timers don't count, calls made at the same moment count only their own time, and each call it makes to another server counts 1 ms; $1.20 per million times it's started (a room starting it, a restart after a failure, its requests' object waking); $0.008 for each copy of it loaded on a day (UTC): one for a version's first rooms, and one more for every `maximumRoomCountPerCopy` rooms (4 by default) running at once; $18 per million files of its logs. A running room's ticks and messages to it cost only their CPU.
- **Relayed data:** $0.20 per GB.
- **Database:** $0.60 per million calls, $4 per million rows written, $0.004 per million read, $0.80 per GB-month stored, and $23.04 per 1,000 hours awake.
- **Requests:** $1.80 per million game server requests, a schedule's run or a webhook event counting as one, and $23.04 per 1,000 hours its object is awake for them.

Only this part shows in dollars. You hear at 80% of a game's budget (`hosting_budget_nearly_used`) and when it's used, by email and in its alerts and webhooks, again for a raised budget; at 80% of the free hosting for a game without a budget, or with one and no credit to spend (`hosting_nearly_paused`). When one run of the meter takes a game straight past a heads-up to its pause, you get both.

**The pause** (`hosting_paused`, with why): no new rooms, connections between players through the relay, or game server requests and schedule runs start until the month resets, the budget is raised or credit comes in. Matches already running get an hour from the pause to finish, every room of the game ending together; the game server's `onEnding` and each player's `ending` event say when (`room.endsAt`). If the pause lifts within that hour, running matches hear the end is called off (`onEndingCancelled`, the `endingCancelled` event, `room.endsAt` back to `null`) within about 5 minutes and take new players again. The game database keeps reading and writing for that hour, so a match's last save lands, then answers `hosting_paused`; exports and erasing a player always work. A pause can come up to 5 minutes after the line is crossed, and what a game uses past its budget or your balance, its finishing hour included, is written off: never charged later. So is what a game without a budget used past its free hosting: a budget you give it later pays only from then on.

**When free hosting runs short,** games with real players go last. Games with no real players, on any account, share part of Zaisma's free hosting each month. When it's gone, each pauses (`hosting_paused`, reason `no_real_players`) until it has real players or the month resets.

**The stop on free rooms** (`free_rooms_stopped`): Zaisma's free room time is limited each month across all games. When it runs out, a game with no budget, or with a budget and no credit to spend, starts no new rooms or connections between players through the relay until the month resets. Players hear `hosting_paused`, and matches already running get an hour to finish, as in a pause. Its database and game server requests go on, up to its own free hosting, until free hosting ends for the month (`hosting_paused`, reason `free_hosting_ended`). A game with a budget and credit isn't touched, and giving a game both lifts the stop for it at once. Rooms on your own server are never limited.

**Credit** is one balance for all your games, in cents, never below zero. You buy it on Stripe's page ($10 buys $10, from $10 to $1,000 a top-up), and Stripe sells it as the merchant of record, handling sales tax and VAT. It never expires and is never paid out; it pays only for Zaisma's services. What's unspent of a top-up refunds to its card for 30 days, on request, and after that stays yours to spend but doesn't refund; credit is spent oldest first, so the newest top-ups hold the balance. Credit only comes in through Stripe: a top-up you pay on Stripe's page, or the monthly credit plan you start there once. You hear when your credit falls under 20% of what there was right after your last top-up (`is_credit_low`, the `credit_low` alert and an email) and when it runs out. Deleting your account refunds what still refunds (credit inside its 30 days; the delete box names any older credit that won't come back), even when Stripe is down at that moment: the refund goes through once it's back.

**The monthly credit plan** keeps credit from running dry: on the 1st of every month (UTC), the day the free hosting resets, your credit goes back to a level you pick, from $10 to $10,000. You start it once on Stripe's page, and Stripe sells every payment as it sells a top-up, with sales tax or VAT on top. The first payment fills credit to the level (at most $1,000: a higher level fills to it from the next 1st). Each 1st pays only what brings the balance back to the level: a quiet month costs what your games spent, and a month with a balance at or over the level, or under $1 short of it, pays nothing. Each payment is a top-up like any other, refundable for 30 days. A declined card shows as `payment_failing` while Stripe tries again over the next days; you hear by email when it's declined and when Stripe gives up, and the plan ends then. One plan at a time, apart from Pro. Stopping it is at once: it holds no prepaid month, and credit already bought stays. Deleting your account stops it first.

**Spending needs you.** Your AI can read all of it, start a top-up or the monthly credit plan (you pay on Stripe's page), refund a top-up, turn a game's budget off or down, and lower or stop the plan. A first or higher budget, and a higher plan level, need your passkey on zaisma.com: through a key it answers `confirmation_needed` (403) with `confirm_url` and `spending_request_id`: Zaisma keeps the exact change, and `confirm_url` opens a sheet on Developer settings naming it ("Starfall's monthly budget, none → $40") with Approve (a passkey tap) and Decline. Only you can approve, for your account alone, and a request expires after a day. `GET /spending-requests/:spending_request_id` shows `request_status` (`waiting`, `approved`, `declined` or `expired`), the change asked for and what it is now. These calls need `credit_access` (see What a key can do).

| Call | What it does |
| --- | --- |
| `GET /spending-requests/:spending_request_id` | A raise in spending you asked for: `{"spending_request": {"id", "request_kind" (`game_budget` or `credit_plan_refill_level`), "game_slug", "game_title", "requested_change", "current_setting", "request_status", "created_at", "expires_at", "answered_at"}}`. `requested_change` and `current_setting` are `{"monthly_budget_cents"}` for a game's budget and `{"refill_level_cents"}` for the plan's level, whose `game_slug` and `game_title` are `null`. Another account's, or an unknown one, answers `no_spending_request` (404). Needs `credit_access` `read`. |
| `GET /credit` | Your credit: `{"credit": {"balance_cents", "is_credit_low", "credit_plan", "top_ups", "games", "entries", "waiting_spending_requests"}}`. `waiting_spending_requests`: each raise in spending waiting for your answer, as `GET /spending-requests/:spending_request_id` answers it, oldest first. `credit_plan`: `null` with no plan, else `{"refill_level_cents", "plan_status", "next_payment_at", "next_payment_cents", "started_at"}`: `plan_status` is `running` or `payment_failing` (the card was declined and Stripe is trying again); `next_payment_at` is the next 1st, 00:00 UTC; `next_payment_cents` is what it pays at today's balance, before tax (0 under $1 or at or over the level). `top_ups`: the last 30 days', newest first, each `{"id", "amount_cents", "refundable_cents", "refund_ends_at", "created_at"}` (IDs `top_up_…`). `games`: games with a budget or spending this month, each `{"slug", "title", "monthly_budget_cents", "spent_from_credit_this_month_cents", "last_month_beyond_free_cents"}` (`last_month_beyond_free_cents`: what last month's use past the free allowance would have cost at today's prices, 0 when it stayed inside). `is_credit_low`: the balance is under 20% of what there was right after the last top-up. `entries`: the last 90 days, newest first, each `{"id", "entry_kind", "amount_cents", "game_slug", "created_at"}`: `top_up` (adds), `hosting_charge` (one per game per day, negative), `refund` (negative) or `written_off` (what Zaisma took on; it never touched the balance). Needs `credit_access` `read`. |
| `POST /credit/top-ups` | Start a top-up: `{"amount_cents"}`, 1000 ($10) to 100000 ($1,000); anything else answers `bad_top_up_amount`, and an account with no passkey and no email answers `account_not_protected` (credit stays with the account: add a passkey or an email on zaisma.com/account first). In an account's first 7 days, top-ups and buys together stay under USD 100 (`new_payer_limit`); past a linked parent's monthly limit, `parent_limit_reached` (403). Answers `checkout_url`, Stripe's page where only you can pay, `expires_at` and `next_steps` (`get_credit` once you've paid). Paying adds the credit within seconds, and games paused for credit start again. Up to 10 top-ups and refunds a minute. |
| `POST /credit/refunds` | Refund what's unspent of one top-up to its card: `{"top_up_id"}`. Answers `refunded_cents` and `next_steps`. `top_up_not_refundable` when it's spent, refunded or over 30 days old; `no_top_up` when it isn't yours. |
| `POST /credit/plan/checkout` | Start the monthly credit plan: `{"refill_level_cents"}`, 1000 ($10) to 1000000 ($10,000); anything else answers `bad_refill_level_cents`. `already_credit_plan` (409) while one runs; `account_not_protected` and `new_payer_limit` as for a top-up, on its first payment; `parent_limit_reached` (403) while a linked parent's monthly limit is set. Answers `checkout_url`, Stripe's page where only you can pay, `expires_at` and `next_steps` (`get_credit` once you've paid). Shares the 10 a minute with top-ups and refunds. |
| `PATCH /credit/plan` | Set the plan's level: `{"refill_level_cents"}`, as above. Lower or the same applies at once; higher answers `confirmation_needed` with `spending_request_id`, or `parent_limit_reached` (403) while a linked parent's monthly limit is set. Answers the `credit` as `GET /credit` does, and `next_steps`. `no_credit_plan` (409) with none. |
| `POST /credit/plan/stop` | Stop the plan at once; credit stays. Answers the `credit` and `next_steps`. `no_credit_plan` (409) with none. |
| `PATCH /games/:slug` with `monthly_budget_cents` | A game's monthly budget: whole cents of at least 100, or `null` for no paid hosting (it pauses at its free hosting). `null` or lower works with a key that has `credit_access` `write`; a first or higher budget answers `confirmation_needed`. A budget under what credit already paid this month pauses the game at once; a higher one starts a game paused on its budget again. |

## Zaisma Pro

Zaisma Pro is $10 a month on your card, apart from hosting credit, for developers with a lot to store. It raises what an account stores to 500 GB and its new data a day to 100 GB (the free limits are under Storage), and its performance checks from 20 a day to 60. Hosting stays on the meter and credit; Pro changes nothing inside games.

Versions a day are the same on every plan: 100 a game, and publishing has no limit. Stats and scheduled releases are free for everyone. You can cancel any time and keep Pro to the end of the paid month, with no refunds for part of a month; then the free limits come back. Your first payment refunds within 14 days of it (`POST /pro/refund`), and Pro ends then: only the account's first Pro payment, while it's the only one, so starting Pro again after a refund doesn't refund again. Live versions stay live past them, and only new uploads must fit. Pro ends at the end of the period Stripe says is paid, so a renewal Stripe retries keeps it until Stripe says it's over. Stripe sells it as the merchant of record, as it does credit. Teen developers buy Pro like anyone; whoever owns the card pays. These calls need `credit_access` (`read` for `GET /pro`, `write` for the rest); `GET /access` answers `plan` (`free` or `pro`).

| Call | What it does |
| --- | --- |
| `GET /pro` | Your plan: `{"pro": {"plan", "pro_ends_at", "is_pro_cancelled", "monthly_price_cents", "limits": {"free": {...}, "pro": {...}}, "limits_for_everyone": {"maximum_version_count"}, "used_today": {"performance_check_count"}}}`. `plan` is `free` or `pro`; `pro_ends_at` is when Pro ends or renews (`null` on free); `is_pro_cancelled` says it ends there instead of renewing; `refund_ends_at` is until when `POST /pro/refund` refunds the first payment (14 days after it, while it's the only one), `null` after that, on free, or when Stripe didn't answer within 3 seconds. Each plan's limits are `{"maximum_performance_check_count", "included_size_bytes", "maximum_new_data_size_bytes"}`. |
| `POST /pro/checkout` | Start Pro. Answers `checkout_url`, Stripe's page where only you can pay, `expires_at` and `next_steps` (`get_pro` once you've paid). `already_pro` (409) while Stripe holds your Pro subscription, cancelled or not (`resume_pro` takes cancelling back); `parent_limit_reached` (403) while a linked parent's monthly limit is set. Up to 10 starts, cancels, resumes and refunds a minute. |
| `POST /pro/cancel` | Cancel at the end of the paid month. Answers the `pro` as `GET /pro` does, and `next_steps`. `not_pro` (409) when you have no Pro or it's already cancelled. |
| `POST /pro/resume` | Take cancelling back before it ends. Answers the `pro` as `GET /pro` does. `not_pro` (409) when you have no Pro or it isn't cancelled; `parent_limit_reached` (403) while a linked parent's monthly limit is set. |
| `POST /pro/refund` | Refund the first payment in full, within 14 days of it, and end Pro now. Answers `refunded_cents` and `next_steps` (`get_pro`). `pro_not_refundable` (409) when you have no Pro, it's past 14 days, or it isn't the account's only Pro payment. |

## Storage

A game can be any size. What's limited is what an account stores and how much new data it sends in a day:

| | Stored | New data a day |
| --- | --- | --- |
| A new account | 10 GB | 10 GB |
| Established (see Standing), or paid by card | 50 GB | 25 GB |
| Zaisma Pro | 500 GB | 100 GB |

Everything stored counts, drafts and old versions too; a file shared between versions counts once, and a file you already store doesn't count as new data. Files sent that never become a version count toward the day, and toward what's stored until a day after your last upload. A game too big for one day's new data goes up over several: what's sent stays, and the upload command sends only the rest.

An account over its limit keeps its live versions. New uploads must fit: `storage_full` says what to delete.

**When nothing pays for what's past the limit,** because Pro ended or credit ran out, a 14-day clock starts. A renewal Stripe is still trying, and the wait after a ruling, don't start it. You hear by email when it starts and 3 days before the end, and `unpaid_files_delete_at` on `GET /storage` says when. At the end, Zaisma deletes files no version uses, then drafts, then the oldest versions, until the account fits. Live versions stay, and so do versions set to publish, picked by a tester link or kept for a person at Zaisma. Setting a budget with credit, starting Pro or deleting enough yourself stops the clock.

**Past what's included,** set a monthly storage budget. Storage then draws from your credit at 12¢ per GB a month, charged a day at a time on what's past what's included, up to the budget and the balance. Credit and budget set how far past it you can go: $10 of both buys room for about 83 GB. If credit runs out, uploads stop fitting and the 14-day clock starts. Stored files never use a game's free hosting.

| Call | What it does |
| --- | --- |
| `GET /storage` | `{"storage": {"stored_size_bytes", "included_size_bytes", "maximum_stored_size_bytes", "allowance_kind", "new_data_today_size_bytes", "maximum_new_data_size_bytes", "monthly_storage_budget_cents", "unpaid_files_delete_at", "spent_this_month_cents", "price_per_gigabyte_month_cents", "deletable_versions"}}`. `allowance_kind` is `new`, `established`, `paid_by_card` or `pro`. `deletable_versions` is the biggest 20 versions that can be deleted now, each `{"game_slug", "version_id", "size_bytes", "created_at"}`; a key limited to some games sees only those. Any key. |
| `PATCH /storage` | `{"monthly_storage_budget_cents"}`: whole cents from 100 to 1,000,000, or `null` for none. A first or higher budget answers `confirmation_needed`, where the developer approves with a passkey tap; off or lower works at once. Answers the `storage` and `next_steps`. Needs `credit_access` write. |
| `DELETE /games/:slug/versions/:version_id` | Deletes one version for good, and the files no other version has stop counting at once. `version_in_use` (409) for one that's live, set to publish or picked by a tester link; `still_scanning` (409) while it's scanned; `kept_for_review` (403) for one a person at Zaisma must keep. Answers `is_deleted`, the `storage` and `next_steps`. Needs `version_access` publish. |
| `DELETE /games/:slug` | Deletes a whole game: `{"confirm_slug"}`, the game's slug again, or `bad_confirm_slug`. It stops at once for every player and is erased a week later, with its versions, database, saves and purchases, and its link is never used again (an erase waits while a report about one of its players is open); until then it stays the developer's and counts toward what they store. A game other people played answers `confirmation_needed` (403) with `confirm_url` and `game_deletion_request_id`, and nothing changes until the developer approves there with a passkey tap. `kept_for_review` (403) for a game a person at Zaisma must keep; `still_scanning` (409) while a version is scanned. Answers `is_deleted`, `erases_at`, the `storage` and `next_steps`. Needs `game_access` write. |
| `POST /games/:slug/bring-back` | Brings a deleted game back until its `erases_at`, as it was before. `not_waiting_to_erase` (409) for a game that isn't deleted; `already_erasing` (409) once its week is over; `game_removed` (403) when Zaisma took it down since. Answers `is_brought_back` and `next_steps`. Needs `game_access` write. |
| `POST /games/:slug/erase-now` | Erases a waiting game nobody but its developer ever played, without waiting: `{"confirm_slug"}`. It always answers `confirmation_needed` first, for the developer's passkey tap. `played_by_others` (409) for a game other people played. Answers `erases_at` and `next_steps`. Needs `game_access` write. |
| `GET /games/:slug/deletion-requests/:game_deletion_request_id` | The developer's answer to a deletion: `game_deletion_request` with `request_kind`, `game_slug`, `game_title`, `player_with_save_count`, `purchase_count`, `is_asked_from_dashboard`, `request_status` (`waiting`, `approved`, `declined`, or `expired` after a day), `created_at`, `expires_at` and `answered_at`. `no_game_deletion_request` (404) for one this game doesn't have. Needs `game_access` read. |

## Players

A signed-in player plays as their Zaisma account in every game, with the same player ID (`player_…`) everywhere; anyone else is a guest with a new ID for each pass, except a guest who bought something, who keeps one ID in that browser (see Guests buy, under Selling with the buy sheet). Your game sees the ID in `room.players`, in `Zaisma.player.getPass()` and as the `sub` of the player pass your own server checks, with `kind` saying `account` or `guest`. Your server checks a pass with `verifyPass(pass, keys, { gameSlug })` from `@zaisma/game-server` (your game's own keys at `https://rooms.zaisma.com/v1/pass-keys/<gameSlug>`: every game's passes are signed with a key of its own, so a pass for another game never checks out against them; the list holds more than one so the next key is out ahead of signing anything: pick by the token's `kid`, as `verifyPass` does, and never pin one or its kind: the list can hold keys of two kinds, see [Signature methods](#signature-methods); `issuerUrl` defaults to `https://rooms.zaisma.com`): a JWT with header `typ` `pass+jwt` and claim `pass_version_number` `1`, refused with a `PassError` whose `code` is `malformed`, `unknown_key` (fetch the keys again), `bad_signature`, `expired`, `wrong_game`, `wrong_issuer`, `wrong_kind` (a receipt, or another JWT) or `wrong_version`. `kind`, `who_reads_my_chat` and `who_can_chat` may gain values, so treat one you don't know as a guest and as `nobody`. An account's pass carries its chat claims and friends' and blocks' tags (below), and says who hears it talk (`who_hears_my_voice`, the same choices, `nobody` while its chat is stopped) and whether it hears others (`voice_hearing_enabled`): see Voice. Zaisma never tells a game anyone's age; a game could guess which chat group is the younger one from its size.

| Call | What it does |
| --- | --- |
| `GET /players/:player_id` | An account's public profile, exactly what a stranger sees on zaisma.com/@username, never its email, age or other games' data: `{"player": {"id", "name", "username", "display_name", "bio", "link_urls", "profile_url", "is_profile_private", "published_games", "played_games", "playing_now", "avatar", "worn_avatar_items", "headshot_url"}}`. `name` is the name to show in games: the username, so nobody can pass as someone else. `username` is unique ignoring case and can change, so key your data by `id`. `display_name` and `bio` are what the player wrote, once Zaisma checked it (`null` when none). `link_urls` are links an adult chose to show. When `is_profile_private` is `true` (they show their profile to friends only), `bio` is `null` and the lists of links and played games are `[]`. `published_games` are the games they made that anyone can find, and `played_games` what they played lately when they show it to anyone, each with a `played_period` (`today`, `this_week`, `this_month`, `earlier`), never a time. `playing_now` is the game they're playing right now when they show that to anyone (`{ slug, title, page_url }`), else `null`, as for a game that isn't out yet. `avatar` is their avatar's look, which `@zaisma/character` dresses their character in by default (a game can switch that off): `{ body_base_name, skin_color, hair_name, hair_color, eye_color, eyes_name, mouth_name, worn_item_names, worn_item_colors }`, names from the free starter wardrobe and the body (`@zaisma/character`'s avatar lists them, with the wear slots each item goes in), and each worn item's `{ item_name, main_color, accent_color }` in the same order (`null` where an item keeps its own colour or has no accent), the look they keep or one of Zaisma's default looks until they choose. `worn_avatar_items` are the avatar items in that look they earned in games, each already in `avatar` as its wardrobe part in its colours: `{ id, item_name, label, slot_name, part_item_name, main_color, accent_color, game }`, `game` being `{ slug, title, page_url }` to credit, or `null` for Zaisma's own (see Avatar items). `headshot_url` is their headshot, an SVG drawn from that look, the picture Zaisma shows for them. A guest's ID, or a deleted account's, is `no_player`; a guest's look is random, made in the game's tab from their guest ID by the SDK's `Zaisma.player.getAvatar`, and never kept. |

A player sits in one of your game's rooms at a time, as on Steam: joining another room closes their seat in the first (the room's players are told "Joined from somewhere else" with close code `4001`, and `onLeave` runs with reason `"left"`). Moves between your rooms (`room.moveTo`, `room.reserve`) and watching never close a seat. A game that keeps players in several rooms at once, like a hangout hub beside its matches, sets `maximumRoomCountPerPlayer` (an integer from 1 to 10, 1 by default; a join past it closes the oldest seat). `playing_now_player_count` (on `GET /games/:slug`) and the game page's playing count count each player once, however many rooms they sit in.

Games and servers get the same with no key at `GET https://rooms.zaisma.com/v1/players/<player_id>` (open to any site, up to 300 a minute per address, answers cacheable for 5 minutes), and in games with `Zaisma.player.getProfile(playerId)`. A player pass proves only who the player is: an account's carries no name, so your server looks the name up there (the Node game server does it for you). It also says how an account's chat reaches, never its age: `who_reads_my_chat` (`friends`, `my_age_band` or `everyone`: the player's own choice; `nobody` while their chat is stopped), `chat_reading_enabled` (whether they read others' chat), an opaque `chat_group_id` (`chat_group_…`, their age band's, different in every game: only `everyone` crosses it), `network_seal` (their network, sealed for Zaisma's witness rule alone and different in every pass) and `who_can_chat`, a stricter stand-in for servers that don't read `who_reads_my_chat`; and its friends and blocks as opaque tags, never their player IDs: `player_tag_id` (its own, different in every game), `friend_player_tag_ids` (its friends', up to 200) and `block_player_tag_ids` (accounts it has a block with, either way, up to 100). Your server asks `passesAreFriends(first, second)`, `passesHaveBlockBetween(first, second)` and `canChat(first, second)` from `@zaisma/game-server` with two checked passes, before passing chat between them. An account in a Zaisma party also carries `party_tag_id` (its party's opaque tag in this game) and `is_party_leader`; `passesAreInSameParty(first, second)`, and `room.partyOf(playerId)` in rooms, say who came together. Inside games, `Zaisma.friends.list()` gives a signed-in player their friends playing this game, with their rooms, and `Zaisma.friends.sendRequest(playerId)` offers a friend request that Zaisma asks the player about first, answering `{ status }`: `sent`, `cancelled`, `already_friends` or `not_taking_requests` (see "Friends in your game" in the README). A game never sees a request; two players who become friends get each other's tags in their next passes.

In games, `Zaisma.player.getPass()` gives this tab's player and their pass (`{ id, name, kind, pass, expiresAt }`) to send to your own server. `Zaisma.invite(room)` opens Zaisma's invite sheet on the game page (the room's QR code, link and code), or on your own site the share sheet or a copied link; it works only right after the player taps or presses a key in the game, so call it from that tap's handler, and it fails with `error.code` `"needs_player_tap"` otherwise. It answers `"opened"`, or `"failed"` when the page couldn't open it; on your own site `"shared"` from the share sheet, `"copied"` the link, `"cancelled"` the share sheet, or `"failed"` (`InviteStatus`; treat a value you don't know as `"failed"`). A game that shows its own player list reads its room's players and draws it, with `room.mute`, `room.unmute`, `room.block` and `room.report` behind its own buttons; the guide keeps its own list for every game, and no call opens it. On touch screens the Zaisma button stays in the top right corner over your game and takes presses there, so keep that corner free of your own buttons on phones and tablets. The reference is `packages/sdk/zaisma.d.ts`, served beside the SDK as `_zaisma/v1.d.ts`.

### Chat

Players type to each other through Zaisma's chat hosting: one call in the game, `room.chat(text)`, sends a message through the room it's in, on Zaisma's rooms or your own server's runner (`zaisma-game-server`). Your game draws the chat box and moderates it; Zaisma decides who may read each message, checks it on its way and keeps none of it. Safety comes from who reads it, not from filtering words: every player 13 and up reads a room's chat by default, across age bands, so every lobby is full of witnesses, and anyone under 18 types only where others read it.

- **Who reads it:** each player chooses who reads what they type: Friends (friends their age), My age band or Everyone (the only choice that reaches other age bands); 13 to 15 start on Friends, 16 to 17 on My age band, adults on Everyone. A message reaches the players that choice takes in who read chat (on unless they turned it off), with no block either way. Guests never type (`room.canChat` is `false`: hide your box's input and offer preset phrases or emotes) but read what players who chose Everyone type, as `chat` events, so keep showing chat to them; a guest is never one of the witnesses below. Spectators neither send nor read chat. `room.chat` resolves `{ sentAt }` even when nobody could read it, so the sender is never told who can't.
- **The witness rule:** a message an under-18 account sends or reads goes only where at least two independent players read it: signed-in accounts that have played a while (a week old, with plays on two days), on networks unlike the sender's and each other's. Whispers (`toPlayerIds`), two-player rooms and friends included: there is no exception. From an under-18 it's otherwise stopped (`chat_stopped`, `not_allowed_to_chat`). From an adult in Zaisma's rooms it goes on to the adults only, and the sender hears it went, so a duo never tells them the other player is under 18. Your game's own whispers or duos built on game messages must carry no typed chat to or from an under-18 either: only `room.chat` passes through Zaisma, and the same rule holds for what doesn't.
- **In the game:** `room.chat(text, { toPlayerIds })` (all players when `toPlayerIds` is left out, up to 2000 characters, up to 20 messages in 10 seconds) resolves once it went, or rejects with `error.code` `chat_stopped` (`error.reason` says why and `error.message` is what to show the player), `chat_not_allowed`, `chat_empty`, `chat_too_long` or `chat_too_fast`. `room.on("chat", ({ fromPlayerId, text, hasSwearing, hasSlur, sentAt }) => …)` brings the others' messages; messages from players this player muted or blocked never come. Show the player's own line when `room.chat` resolves.
- **Who's typing:** `room.setTyping(isTyping, { toPlayerIds })` says this player is typing a message, and `room.on("typing", ({ playerId, isTyping }) => …)` with `room.typingPlayerIds` says who is, for dots over a head or "Emma is typing…". It reaches exactly the players that player's chat could reach right now (their choice, groups and blocks, or `toPlayerIds` of them) and carries no text; a muted or blocked player's never arrives. Call it with `true` on every key and `false` when the box empties: the SDK sends it once, then every 3 seconds while it stays true, and it ends for the others when the message arrives or after 6 seconds of silence. It does nothing for a player who can't chat, counts as one of the room's messages each time it's sent, and a room on a game server older than `@zaisma/game-server` 2.5 ignores it.
- **Your game server decides first:** `onChat(state, player, room, { text, toPlayerIds })` runs before Zaisma's filter, in both runtimes, the way `canJoin` runs before a join: answer `true` to send it, `false` to stop it (the sender's `room.chat` fails with `chat_stopped`, reason `stopped_by_game`, "Your message wasn't sent."), or `{ toPlayerIds }` to send it to fewer players (a team chat, a player your moderators muted). It can only narrow: players outside what Zaisma allows are dropped. Only decide in it: `room` can be read, not changed. A game server without `onChat` sends every message on to the filter.
- **The filter:** every message an under-18 account sends or reads is checked on Zaisma's side for one thing, and it never grows: contact details in any disguise (a run of 7 or more digits, numbers written as words or sent a few digits at a time, handles, links, "add me on…"), moving to another app or meeting up in real life. Everything else is your call: swearing, sexual words and slurs are flagged (`hasSwearing`, `hasSlur`) and let through, and what you don't want goes by your moderation and player reports. No AI decides anything in chat. The verdict is one for the whole message, never per receiver. A guest has no age, so a message the filter would stop toward an under-18 never reaches a guest: in Zaisma's rooms it goes on to the others without the guests; on your own server (`checkChat`'s one verdict) it's stopped.
- **Between adults** nothing is filtered, unless your game server sets `adultChatFilterEnabled: true`: then contact details are stopped between adults too, for free.
- **Reports carry the lines:** on a Zaisma page, `room.report(playerId, reason, details)` opens Zaisma's report sheet beside the game, filled in, and resolves `{ isReported: true }` once the player sends it, or rejects with `error.code` `"report_not_sent"` when they close it without sending. Leave the reason out there and the sheet asks the player. The sheet asks the SDK for that player's last 20 lines on this screen, and the player ticks the ones to send. Only a report the player sends from Zaisma counts toward the steps a few trusted reports take at once (a mute in that room, a chat pause): a report a game sends by itself, off Zaisma or from its own server, still reaches Zaisma but never counts. `get_reports` and the `player_reported` webhook carry the reported player's own ticked lines as `chat_messages` (`from_player_id`, `text`, `sent_at`): what the reporter's game showed, not a record Zaisma kept. Reasons are `real_life_threat`, `personal_details`, `following_after_block`, `sexual`, `wrong_age` and `under_13` (Zaisma looks), and `harassment`, `cheating` and `other` (passed to you).

A chat box to copy, all of it in the game (a `<div id="chat-log">`, an `<input id="chat-input">` and a `<button id="chat-send">`; games run in a frame that doesn't submit forms, so it sends on the button and Enter):

```js
const room = await Zaisma.joinRoom();
const log = document.querySelector("#chat-log");
const input = document.querySelector("#chat-input");
const send = document.querySelector("#chat-send");
const nameOf = (playerId) => room.players.find((player) => player.id === playerId)?.name ?? "Someone";
function addLine(name, text) {
  const line = document.createElement("div");
  line.textContent = `${name}: ${text}`; // textContent: never as HTML
  log.append(line);
  log.scrollTop = log.scrollHeight;
}
input.hidden = send.hidden = !room.canChat;
room.on("chat", (chat) => addLine(nameOf(chat.fromPlayerId), chat.hasSlur ? "(hidden)" : chat.text));
async function sendLine() {
  const text = input.value;
  input.value = "";
  try {
    await room.chat(text);
    addLine(room.me.name, text);
  } catch (error) {
    addLine("Zaisma", error.message);
  }
}
send.addEventListener("click", sendLine);
input.addEventListener("keydown", (event) => event.key === "Enter" && sendLine());
```

Every answer from the filter is `{ isAllowed, reason, message, hasSwearing, hasSlur }`: `reason` is `contact_details`, `chat_paused` (the sender's chat is paused or removed), `too_long` (over 2000 characters: checked whole, never cut), `not_allowed_to_chat` (too few independent players read a message with an under-18 in it, or on your own server `canChat` says no for a receiver) or, from your own server's `checkChat`, `unchecked` (Zaisma couldn't be reached: don't deliver it); `personal_details`, `sexual` and `slur` are in the types but never given. `message` is the words to show the sender, which never mention age or the other player ("Contact details can't be sent here.").

- **Other text players type:** `Zaisma.checkChat(text)` answers the same for up to 2000 characters (`too_long` past that), with the tidied `text`, for text that isn't chat, like a name for a world. It checks the text alone and keeps nothing.
- **On your own server without the runner:** `checkChat({ text, senderPass, receiverPasses, isAdultFilterEnabled })` from `@zaisma/game-server`, with the passes of everyone who'd read it as your server received them, after `canChat(sender, reader)` says each may: the first pass is the sender's and the second the reader's, so the order matters (ask both ways for a two-way check, like voice). The runner does this for `room.chat` itself, in checks of 50 readers each for a bigger room, and delivers a message to all its readers or, if one left meanwhile, stops it. Your server is trusted to send the passes of the players who really read the message, as it's trusted to call `checkChat` at all. It keeps each sender's last 5 messages from the last 2 minutes in memory and sends them along, and it answers `unchecked` when Zaisma can't be reached: don't deliver those. Zaisma applies `canChat`'s rule and the witness rule itself too: if a receiver may not read the sender, or the message has an under-18 in it and fewer than two independent players read it, it answers `not_allowed_to_chat`, one verdict for the message that never says which receiver (between two players, a stop does show that one of them is under 18). It's free. A player your server let in from outside Zaisma (a game played off its Zaisma page, `kind` `outside_zaisma`) goes as `null` in place of a pass: a message between them and an under-18 account is `not_allowed_to_chat`, between them and adults it's checked as between adults, and one among such players only is allowed without asking Zaisma. Underneath it's `POST https://rooms.zaisma.com/v1/chat/check` with `{ gameSlug, senderPass, receiverPasses, text, recentTexts, isAdultFilterEnabled, roomCode }` (`roomCode` optional: the room's six-letter code, so a player trusted reports muted in that room stays muted there; a pause everywhere reaches your server through the pass's `who_reads_my_chat`, `nobody`) (up to 50 receivers, 2000 characters, 5 recent texts), up to 120 a minute per game and sender; a pass that isn't valid for the game is `bad_pass` with its `field` (`senderPass` or `receiverPasses`). In Zaisma rooms, `checkChat` throws a `ChatCheckError` with code `own_server_only`: send chat with `room.chat` there.

Contact details stopped toward under-18 accounts five times in a day pause the sender's chat for an hour. A paused account's next pass says `who_reads_my_chat: "nobody"` (and `who_can_chat: "nobody"`), so `canChat` stops it on your server too. Zaisma keeps no chat.

### Voice

Players talk to each other in a room with `room.voice`, through Cloudflare's media server, so nobody sees anyone's address. Your game holds the microphone and plays the voices, with its own volumes, placement and effects; Zaisma decides whose voice reaches whom, by chat's rules, and keeps none of it.

- **Who hears whom:** each player chooses who hears them talk (Friends, My age band or Everyone, starting where their typed chat is, `who_hears_my_voice` on their pass) and whether they hear others (`voice_hearing_enabled`). A voice reaches the players that choice takes in, with no block either way and not muted by them. Guests never talk (`room.canTalk` is `false`) and join to listen: they hear players who chose Everyone, and are never one of the witnesses below. Spectators have no voice.
- **The witness rule, for voice:** anyone under 18 is heard, and hears adults, only while at least two independent players hear that voice too (the same independent players as chat's). In a duo, in proximity voice with one other player in range, or on a team of two, an under-18's voice goes quiet both ways, and the moment a witness leaves it's cut. No filter listens to voice: a report carries the last 30 seconds the reporter heard instead.
- **In the game:** `await room.voice.join()` (call it from a tap: browsers play sound only after one) asks for the microphone when the player can talk (the game needs `microphone_enabled` on), and rejects with `voice_not_allowed` (a spectator), `voice_unavailable` or `hosting_paused`. A no to the microphone still joins, to listen (`room.voice.isListeningOnly`), and the room's `error` event says `microphone_refused`; `room.voice.join()` again from a tap asks again. `room.voice.join({ isListeningOnly: true })` joins without asking, for a Listen only button. A guest who listens is on your meter like anyone: to leave guests out, don't join them, and `room.setHeardSpeakers(guestId, [])` on your server silences anyone, which stops what they cost. `room.on("speaking", ({ playerId, isSpeaking }) => …)` says who's talking, this player included; `room.voice.speakerPlayerIds` (and the `voiceSpeakers` event) is whose voices reach this player now. `room.voice.setMicrophoneMuted(isMuted)` for a mute button or push-to-talk; `room.voice.leave()`, or leaving the room, ends it.
- **A speaker icon:** `room.voice.levelPctOf(playerId)` is how loud a voice is on this device right now, 0 to 100, measured ten times a second, this player's own microphone included: ease a speaker's waves toward it each frame. `room.voice.microphoneMutedPlayerIds` (with the `voiceSpeakers` event) is who among the voices this player hears muted their own microphone, for a crossed-out speaker; this player's own is `room.voice.isMicrophoneMuted`, and `room.voice.hasMicrophone` says whether they're in voice with one. A player with no microphone is in none of them.
- **Proximity and effects:** `room.voice.setSpeakerVolume(playerId, volumePct)` (0 to 100; at 0 the voice isn't sent at all, so nobody pays for it) and `room.voice.setSpeakerPan(playerId, panPct)` (-100 left to 100 right) place each voice; `room.voice.audioNodeOf(playerId)` hands you its sound to run through your own Web Audio nodes (a radio's crackle, a muffled wall) to `room.voice.outputNode`.
- **Echo:** the microphone is echo cancelled against everything the computer plays where the browser can (Chrome 141 and newer), your game's sound included, so a player on laptop speakers sends neither the others' voices nor the game back. Elsewhere it cancels the voices, which play through `room.voice.outputNode`: route your game's own sound there too (made in `room.voice.audioContext`), or a phone's microphone picks it up.
- **A shaky connection:** each voice keeps at least 200 ms buffered, so a Wi-Fi stall plays a little late instead of cutting out.
- **Your game server's rules, the backstop:** `room.setVoiceGroup(playerId, groupName)` puts a player in a group (a team, a squad's radio: 1 to 40 characters, `null` for none), who then hears and is heard only within it; `room.setHeardSpeakers(listenerPlayerId, speakerPlayerIds)` limits whom a player hears (proximity: only those in range; `null` for everyone allowed); `room.setHeardSpeakerCount(count)` sets how many voices each player hears at once, 1 to 32 (16 unless you set it), the loudest past that. A changed game can't hear past these: Zaisma's room makes every connection itself.
- **What it sends:** Opus at about 24 kbps in 40 ms packets, nothing while a player is silent: about 33 kbps on the wire while talking, 1 kbps silent. Voice is its own line on the meter, `voice`, at $0.20 per GB Cloudflare's media server sends your players (four times Cloudflare's $0.05): 12 players all shouting nonstop for 5 minutes, each hearing the other 11, is about 3 cents; a normal lobby, under 1 cent.
- **Reports:** a report about a player, from Zaisma's report sheet or a game's own `room.report`, can carry the last 30 seconds this player heard (the SDK keeps them in memory only, as they play). Only Zaisma hears it; it's never passed to you, and it's deleted with the report.
- **On your own server:** your players join a voice channel on Zaisma with a ticket your server signs: make the game's ticket secret once with `create_ticket_secret` (`POST /games/:slug/ticket-secret`, shown once; keep it only on your server), then `voiceTicket(playerPass, channelName, ticketSecret, { voiceGroupName, heardSpeakerPlayerIds, heardSpeakerCount })` from `@zaisma/game-server` for a player whose pass you checked, and send it to their game, which joins with `room.voice.join({ ticket })`. A ticket lasts 5 minutes, enough to join; for a new team or range, send a new one (`room.voice.updateTicket(ticket)`). Channel names are 1 to 40 of `a-z 0-9 - _ :`, like `match-12`. Without a ticket a room on your own server answers `voice_ticket_required`; a ticket for another player, channel or game, expired, or signed with another secret is `voice_ticket_refused`. `canVoiceChat(speakerPass, listenerPass)` is the pass rule if you pass voice yourself; Zaisma applies it and the witness rule on its channels.
- **Trying it:** voice goes through Zaisma's media server, so the local bench (`npx @zaisma/cli play-locally`) has none: your game's `room.voice.join()` answers `voice_ticket_required` there. Try voice on Zaisma, through a tester link (`add_tester_link`), with a friend or a second browser.

```js
// Push-to-talk with proximity: the game holds the microphone, Zaisma decides who hears it.
const room = await Zaisma.joinRoom();
joinButton.addEventListener("click", async () => {
  try {
    await room.voice.join({ isMuted: true });
  } catch (error) {
    showNote(error.message);
  }
});
addEventListener("keydown", (event) => event.key === "v" && room.voice.setMicrophoneMuted(false));
addEventListener("keyup", (event) => event.key === "v" && room.voice.setMicrophoneMuted(true));
room.on("speaking", ({ playerId, isSpeaking }) => setMicIcon(playerId, isSpeaking));
function everyFrame() {
  for (const other of room.players) {
    if (other.id === room.me.id) continue;
    const distanceM = distanceTo(other.id);
    room.voice.setSpeakerVolume(other.id, Math.max(0, Math.round(100 - distanceM * 5)));
    room.voice.setSpeakerPan(other.id, Math.round(directionTo(other.id) * 100));
  }
}
```

## Room connections

How a room and each player's game stay in touch, the same in Zaisma rooms and on your own server (the Node runner): how a dead connection is noticed, what happens to a player whose connection drops or who walks away, the limits on what players send, and why a connection closes.

### Staying connected

- **A real-time room is never quiet:** a room that ticks at least once a second sends a player's game a tiny beat whenever it has sent it nothing for 250 milliseconds, so the SDK notices a dead connection after 0.6 seconds of silence (not while the player is away or the game is hidden). On a slow line it waits four of the line's round trips, up to 2 seconds, since a beat there is often that late. It opens a second connection beside the quiet one and keeps whichever answers first, so a connection that was only slow costs nothing. The quiet one answers with the pong to a ping sent as it went quiet, which proves it carries both ways: after a silence the room's side can be back seconds before what the game sent gets through.
- **What often means the network changed is checked at once:** the network coming back, the game shown again, a device waking up, a change of network. The room has 1 second to answer a ping, or the SDK connects again; a try that was waiting goes now. When the browser itself says the network changed (back online, or another kind of network), a real-time room's connection gets a second one beside it at once (at most every 10 seconds): on the network that went, the open one never answers, and the second takes over with nothing lost; where the open one answers the ping, the second is let go before it asks the room for anything, and your game hears of neither.
- **The SDK pings** the room every 25 seconds (the room answers without waking up), and reconnects by itself when a ping goes unanswered for 15 seconds, or in a real-time room (one with `ticksPerSec`) after 8 seconds without a word from the room, which probes every 2 seconds (not while the player is away or the game is hidden).
- **Reconnecting** tries at once, then after a quarter of a second, doubling each try up to 2 seconds for the first half minute after the drop and up to 8 seconds after it (each up to a quarter longer, so a room's players don't all come back at the same instant), with no limit, and `room.connectionStatus` is `"reconnecting"` meanwhile. A try that hasn't opened after 1.5 seconds gets a second one beside it, and after 3 seconds both are let go and a fresh one starts (then after 4, 4, 6 and 8 seconds), so a try sent into a network that went never holds the connection back. Your game keeps the same room object: the `players` event and your game server's messages carry on once it's back.
- **Nothing is lost over a drop:** both sides count the game's messages and bytes on a connection, so nothing is added to them. Back on a new connection, the SDK says how many arrived and the room sends the rest again, in order, before anything new; the room says how many of the game's arrived and the SDK does the same. The room keeps each player's last 256 reliable messages (up to 256 KB), and what it sends a player while their connection is gone waits for them the same way. Latest-only sends never go again: the next one replaces them. Past what's kept, or once the player is out of the match, the connection starts afresh, as a new join does.
- **A pass that runs out mid-match keeps its player's place:** a pass lasts a day, and a room (Zaisma's or the Node runner) still takes one for a day past that from a player it has a place for, in the match or with a held seat, so a drop late in a long session brings them back. It joins nothing new: anyone else's run-out pass is refused (`bad_pass`), and `verifyPass` in your own code refuses every run-out pass.
- **A connection a newer one replaced is heard no more:** what it still brings late, the player's game sends again on the new one, so nothing counts twice, on the Node runner as on Zaisma's rooms.
- **The room drops** a connection with no ping or message for 75 seconds (a closed laptop, lost signal): Zaisma rooms check when one is due (a connection's 75 seconds, an idle player's time, a held seat), sleeping in between, the Node runner every 5. The SDK says goodbye as the page closes, so most players who leave do so at once.
- **`room.connectionStatus` is the socket only:** `"connecting"`, `"open"`, `"reconnecting"` or `"closed"`. Whether the player is in the match is `room.awayReason` (below), so a player who walked away with the socket still open stays `"open"`.
- **Sends wait while it's down:** reliable `room.send` and `room.sendBytes` calls made while the connection is gone, or while the player is away, are kept in order and go once the room lets them back in, before any latest-only sends that waited. On a connection that went quiet (`"reconnecting"` from the moment the SDK notices), sends carry on until 30 frames have gone since the room was last heard, then wait the same way: one that was only slow for a moment holds nothing up, and one that carries nothing never has more on it than the room takes at once when it carries again. After a quiet spell fewer go at once, by what the quiet connection may still deliver, and the rest follow at the room's pace. Up to 60 wait (the room's burst, so the flush never trips `too_fast`), beside any that go again after a drop; past that the oldest is dropped and the `error` event says `send_queue_full` once per outage. Both calls return `false` only once the room is gone (ended, kicked or left).

### Dropped players

A blip is the most common thing that goes wrong online, so a player whose connection drops stays in the match for a while instead of leaving it:

- **A drop under 3 seconds is nobody's business:** the SDK is back before your game server or the other players hear of it. No `onAway`, no `awayReason`, and what was sent meanwhile arrives in order. Only the player's own game sees `connectionStatus` `"reconnecting"`, at once.
- **Away, reason `lost`:** past those 3 seconds, the player stays in `room.players` for the rest of `reconnectTimeoutSec` (30 by default, 0 to 300, counted from the drop). The game server's `onAway(state, player, room, { reason: "lost" })` runs if it has one, `room.awayReason(playerId)` answers `"lost"`, and every player's game sees `awayReason: "lost"` for them in `room.players` and the `players` event. They don't count as playing, nothing is sent to them, and their seat counts toward `maximumPlayerCount`. If they were the host, the next player is host until they're back.
- **Freeze them:** a game that does nothing shows them standing still. A real-time game can freeze their character, skip their turn or pause the match: in `onTick`, skip players whose `room.awayReason(playerId)` is `"lost"`, and in the game, draw them dimmed or "reconnecting" from `awayReason`.
- **Back in time:** the SDK reconnects by itself, `onBack(state, player, room)` runs (not `onJoin`, and `canJoin` isn't asked), and `awayReason` goes back to `null` for everyone. Your game server's reliable messages to them meanwhile reach them first, in order (the last 256, up to 256 KB); send them the full state in `onBack` where your game sends more than that while they're gone, or sends its state latest-only.
- **Not back in time:** they leave the match: `onLeave` with reason `lost`, and the room holds their seat for `seatHoldDurationSec`, so a later return gets `onJoin` with `joinInfo.isReturning`.
- **`reconnectTimeoutSec: 0`** takes a dropped player out of the match once the 3 seconds are up (`onLeave`, reason `lost`).
- **`onAway` takes over idle and hidden too:** with `onAway`, a player who goes idle or hidden stays in the room until your game decides (below). To freeze dropped players while leaving idle and hidden ones to the room, read `room.awayReason` in `onTick` instead of adding `onAway`; `onBack` alone changes nothing else.

Real-time rooms notice a silent drop within seconds (their probes); turn-based rooms keep the slower 75-second check, so they can sleep between moves.

### Updates

A version you publish (or roll back to) reaches running matches at their next match, now or at once: `match_update_mode` `"next_match"` (the default), `"now"` or `"at_once"` on `publish_version`, on `upload_files` and `POST /games/:slug/versions` with `publish_when_approved`, `zaisma publish --match-update-mode now`, `zaisma upload … --publish-when-approved --match-update-mode now`, or what the dashboard asks as you publish with players in rooms (New rooms only, After a warning, Right away).

**Now and at once keep everyone in.** A version that changes only the game server takes over under the match, with nobody disconnected and nothing reloaded; one that changes the game's own files saves the room as it is at the switch and its players' games reload, a blink. Either way each match goes on where it was, on the new version, so a match your game server can't read in `onRestored` is lost, and one kept only in players' games starts over. `now` says it's coming and switches 10 seconds on, or when `onVersionUpdate` says; `at_once` switches right away, for building while friends play, or a fix that can't wait. The dashboard says how many players are in a room right now as it asks (`in_room_player_count` on `GET /games/:slug` and `get_game`), and `zaisma publish` says that and what happens to them before it goes. Gentler: the default `next_match`, `now` with `onVersionUpdate` to switch a match at a natural break, and `Zaisma.versions` so a game not in a match switches when it says.

- **Now, in a match:** every live room of the game hears it within seconds (a room that slept through it finds it within a minute of waking). Players' games get the room's `versionUpdate` event, `{ versionId, appliesAt, isReloading }`, to show a countdown or save. Without `onVersionUpdate`, the match switches 10 seconds later. With `onVersionUpdate(state, versionUpdate, room)`, the room waits for your game server: call `room.applyVersionUpdate()` at a good moment, like the end of a round, or it switches at `versionUpdate.appliesAt`, 5 minutes on. Published `at_once`, it hears it and the match switches right after. A game that doesn't listen to `versionUpdate` needn't: Zaisma's page tells its players an update is coming. Keys held through the reload still count in the reloaded game: it hears `keydown` for them with `repeat` true (the input piece, from 1.2, takes that as held). A game on the online core (the net piece, from 2.3) keeps every character where it was, with the fields both versions have; new fields start at their defaults. While a match stops to switch (the game's files changed), `room.isSwitchingVersion` is true in players' games: hold the player still, as the online core does, so nothing they see is past what the match saved. When `room.isReloadingForVersion` is true as well, the page reloads the game, so nothing it does meanwhile is kept: it may play on, and Zaisma's page keeps it running on screen until the new version draws. The online core (from 2.4) lets the player's own character run on then, sending nothing, and the new version starts them where the match saved them.
- **The switch:** the new version's game server starts from the match's state: `onRestored(state, restoreInfo, room)` runs with `restoreInfo.restartReason` `version_switch`, `restoreInfo.savedVersionId`, the version the state comes from, and `lostDurationSec` 0, so you can bring an older state up to date (or `room.end()` the match if you can't). When only the game server changed, it opens beside the old one while the match plays on and takes over between two ticks (when every player's game runs a current SDK; an older one, or a client of your own, has its connection closed with `4004` and comes back by itself): every connection stays open, what players sent meanwhile reaches the new version after `onRestored`, and players' games hear the room's `versionUpdated` event, `{ versionId }`, to take a countdown down. When the game's own files changed (`isReloading`), the room saves, its connections close with code `4004`, the game page reloads the game in place at the new version, with its save, and `Zaisma.joinRoom()` with no code brings the player back into the same room; the page starts downloading the new version's first files as the update is announced, so the reload finds them there. Players come back as dropped players do (away, reason `lost`, for `reconnectTimeoutSec`, then a held seat), so a slow reload still finds its place. The game page's bar says Updating meanwhile; nothing covers the game.
- **Now, not in a match** (a single-player game, or a menu): never forced. The game page notices within 2 minutes. A game listening to `Zaisma.versions.on("update", (update) => …)` switches when it says, with `update.apply()` (at a checkpoint, back at its menu), and the page reloads it with its save; otherwise the bar beside the game shows Update, and the player taps it when they're ready, or gets the new version the next time they open the game.
- **Next match:** nothing changes for running matches: a room keeps the version it started on until its match ends. A room that never ends (a kept world, a lobby) can move anyway: its game server's `onVersionAvailable(state, versionAvailable, room)` hears the version within about a minute of the publish, `{ versionId, isReloading }`, and `room.applyVersionUpdate()` then switches it as a `now` update does, at a moment the game picks.
- **A room on another version:** a player always plays the version their room runs. A Zaisma room whose game server runs another version than the player's game (an open tab from before a publish, or a friend's match still finishing on the version before) turns a newcomer away with `other_version`, and on the game's Zaisma page the game reloads at the room's version, with its save, and joins it; your game never sees it. While the room runs it, the game's address serves that version's files to the room's players, as long as it's one you could roll back to (the live version and the last 5 that passed), and not held or taken down. Players already in the room are never turned away this way, and rooms with a built-in game server have no version of their own. Outside Zaisma, through a tester link, or when that version is no longer kept, the join fails with `other_version`.
- **After a reload,** a game knows why: `Zaisma.page.reloadReason` is `version_update` when an update reloaded it, `player` for the player's own reload and `null` on a first load, and `Zaisma.page.previousRoomCodes` lists the rooms it was in, to join each again; `previousRooms` gives each with its labels, so a party and a match tell apart.
- **On the bench,** `POST /bench/api/version-updates` plays either mode on your own computer.
- **On your own server** `onVersionUpdate` and `onVersionAvailable` never run and `room.applyVersionUpdate()` does nothing: the game page still reloads players' games after a `now` publish when they're not in a match, and you restart your server to switch it (the Node runner brings its matches back, below).

### Restarts

Zaisma restarts its rooms whenever Zaisma itself is updated, and a match carries on:

- **An update of Zaisma's rooms loses nothing:** within a minute of it, each real-time room with players in it stops where it stands, saves that instant, and restarts on the new code. Its players' games reconnect by themselves and carry on from the same instant, usually within a second: nothing either side sent is lost or arrives twice, nobody is away, and the game server hears nothing (no `onRestored`, `onAway` or `onBack`). What the game server kept in its own variables, outside the room's state, is gone, as after any restart.
- **Saved every second, for the restarts nobody plans:** a real-time room saves its game server's state every second (a state of over about 600 KB as JSON less often, never less than every 5), or every `stateSaveIntervalSec` (1 to 60) when the game server says, only when it changed, as each player joins, and once more when everyone walks away or leaves; a turn-based room saves after every change. A state over 32 MB as JSON isn't saved: the game's logs say so once, and a restart starts that room fresh.
- **Back about a second behind:** a room restarted without warning (Cloudflare moved it, or your own server stopped) starts from the last save instead of `setup`; a real-time room (one with `ticksPerSec`) also runs `onRestored(state, restoreInfo, room)` once, and so does a turn-based room that had players in its match (it loses no moves, only the connections): `restoreInfo.savedAt` (an ISO time), `restoreInfo.lostDurationSec`, the seconds of play since then that are lost, and `restoreInfo.restartReason`: `rooms_restarted` (Zaisma restarted its rooms, or your own server restarted), `version_switch` (the room moved to a newer version, `match_update_mode` `now`), `kept_room_restore` (you put a kept room's world back, `restoreInfo.keptRoomRestore` says which), `out_of_memory` (below) or `out_of_cpu` (a call ran on until Cloudflare stopped it, at about 2 seconds of CPU: a fresh copy carries on from the state, the room never stopped, its players all still there). Use it to resync clocks, load less or tell players.
- **Over its memory:** a game server's copy has 128 MB (`GAME_SERVER_LIMITS.maximumMemorySizeBytes`), its data files included, shared by up to 4 of its version's rooms: the game server's `maximumRoomCountPerCopy`, 1 to 4, 4 by default. A new room takes the first copy with space, and one more copy is loaded only when the ones before it are full; the game server outside rooms (requests, schedules, webhooks) runs in the first. A game whose room needs more than a quarter of the memory sets the number lower: each copy loaded on a day is on the hosting meter (`loaded_copy_count`), and `get_stats`' `game_server_memory.maximum_room_count_per_copy` says the live version's number once one of its rooms has started. On your own server every room runs in the one process, and the option changes nothing. Past it, Cloudflare starts the copy again, empty: its rooms never stop, and carry on from their state (a real-time room's as of its last copy, taken as often as its cost allows: every half second or so while copying it takes under 3% of the room's time, every 5 seconds at most), with everything outside the state gone. Each room's `onRestored` runs then with `restartReason` `out_of_memory`, its players all still there. You hear it once a version (a game server error, `game_server_error_found` and an inbox notice), and the count goes on in `get_stats`. A room whose copy goes over 3 times within 5 minutes tells you once more to roll back to the last version that worked; at 5 it ends its match, as one over its CPU does, and players are told the game's server stopped working. A new version, or a rollback, starts the count fresh. The usual causes: maps or files loaded and never freed, lists that keep growing, caches with no cap. play-locally's bench measures the whole of it and warns at 80% (below).
- **After a restart nobody planned, players come back as dropped players:** everyone who was in the match is away with reason `lost` (`room.awayReason` answers it in `onRestored`), `onAway` runs for each, and they have the whole `reconnectTimeoutSec` from the restart. Their connections drop (the Node runner closes them with code `1012` as it stops), the SDK reconnects to the same room by itself, and `onBack` runs for each one back; anyone who isn't leaves as `lost` (above).
- **A room that empties** keeps its saved state for a day, so players rejoining it find the match as it was (a real-time room's `onRestored` runs then too, with `lostDurationSec` 0: it saved as the last player left). A kept room keeps it until it ends (see Kept rooms below). A match that ends keeps nothing.
- **On your own server** the Node runner saves to its `--room-state-file` (`zaisma-room-states.sqlite`) the same way, and saves every room when it's stopped, so a clean restart loses nothing.

### Walking away

Players who walk away stop holding seats and running matches, with no code:

- **Idle:** after `idleTimeoutSec` without input (600 by default, 30 to 86400), the SDK asks "Still there?" for 30 seconds; no answer, and they walk away (`idleCheck`: `"server"`, the default, `"client"` or `"off"`).
- **Hidden:** in a real-time room, a game hidden for 2 minutes counts as away.
- **What happens:** with `awayMode: "hold"` (the default), they leave the match (`onLeave`, reason `idle` or `hidden`) and the room holds their seat for `seatHoldDurationSec` (300 by default, up to 1800, 0 for none); any input brings them back, and `onJoin` gets `joinInfo.isReturning`. `awayMode: "lobby"` sends them to the room that made this one (`room.reserve`). With `onAway`, they stay in the room and your game decides: kick them, move them or keep them.
- **In the game:** the `idle` event hands `{ idleStatus, answerTimeoutSec }`: `"asking"` when it's time to ask (listening replaces Zaisma's "Still there?" plate), then `"answered"` on input or `"timed_out"` as the room hears they walked away. The `away` event hands `{ awayReason, seatHoldDurationSec }` and `room.awayReason` says `"idle"` or `"hidden"` until they're back. The `back` event hands `{ roomCode, isSeatHeld, rejoin() }`: `isSeatHeld: true` once the room let them back into their held seat; `false` on their first input after the seat ran out, when listening for `back` leaves rejoining to your game (`back.rejoin()`), and without a listener the SDK rejoins by itself.

### Message limits

- **From each player:** up to 16 KB a message (or bytes), and 30 a second with a burst of 60. The SDK throws `too_big` before sending one over 16 KB; past the rate, that message is refused with an `error` event (`too_fast`) and the connection stays open.
- **Who sent it:** a message or bytes the game server passes on from one player carries `fromPlayerId` (its send options' `fromPlayerId`; the relay always sets it), and the game's `message` event hands `(message, fromPlayerId)`, `bytes` hands `(bytes, fromPlayerId)`, with `null` for the game server's own.
- **Join and setup data:** up to 4 KB of JSON (`joinData`, `setupData`).
- **From the room:** what your game server sends isn't capped, but a player who can't keep up is dropped (below).

### Ping and the room's clock

- **Ping:** the game server reads a player's round trip with `room.pingDurationMs(playerId)`, and the player's game reads its own with `room.pingDurationMs`: the same number, in milliseconds, smoothed so one slow packet doesn't make it jump. It's `null` until the first measurement, right after the player joins.
- **Measured by the room:** the room sends each player a small probe right after they join (a few, over their first seconds, until their ping settles), every 2 seconds while a real-time room ticks (turn-based rooms keep sleeping between moves), and whenever 256 KB has gone out to them; the SDK answers it at once. Answers aren't game messages: they don't count toward a player's 30 a second, your message stats or the idle check. Since the room measures it, a player can only make their ping look worse by answering late, never better, so cap any lag compensation that uses it.
- **One clock:** `room.serverTimeMs()` is the room's clock now, in epoch milliseconds, on the game server (like `Date.now()`) and in every player's game, where the SDK estimates it from the probes. A time the game server sends means the same moment for everyone, like `{ startsAtMs: room.serverTimeMs() + 3000 }` for a countdown.

### Slow connections

A player whose connection can't keep up is dropped before the room has to hold a growing backlog for them: when a probe has gone unanswered for 8 seconds, or 2 MB has gone out to them since the last probe they answered. Their connection closes with code `4003` and they become a dropped player (above): away with reason `lost` for `reconnectTimeoutSec`, while the SDK reconnects by itself, so they come back caught up. Send a returning player the full state in `onBack`, and in `onJoin` when `joinInfo.isReturning`, not just what changed (state sync does it by itself). A room's memory for its players stays bounded, and one bad connection can't stall a match for everyone else.

Before that, a connection can be **backed up**: 64 KB or more sent to it and not through yet. On your own server, that's the socket's `bufferedAmount`; in Zaisma rooms, 64 KB or more sent since the last probe the player answered, while a probe of theirs is 250 ms later than their ping. State sync skips a backed-up player and latest-only messages wait for them (below), so a slow player never builds a queue of stale updates.

### State sync

An optional building block for real-time worlds, the same in Zaisma rooms and on your own server: your game server keeps its state as a plain object, and with `stateSyncEnabled: true` each player's game gets it without your code sending anything.

- **A full copy, then what changed:** a player gets their whole view as they join (and after reconnecting), then, after each tick (or each handler, in a turn-based game), only what changed since their last: `{ type: "state", serverTimeMs, full }`, then `{ type: "state", serverTimeMs, changes }`. Each change is `[path, value]` (set) or `[path]` (remove), with `path` the keys and indexes from the top: objects by key, arrays by index while their length stays the same and whole when it changes. `serverTimeMs` is the room's clock as it was sent. Nothing goes out when nothing a player sees changed.
- **Each player's view:** `stateView(state, viewer, room)` answers what `viewer` sees, like only what's near them in a big world or without the other team's hand; without it, everyone sees the whole state. It runs for every player on every tick, so keep it cheap, and it only answers: a call in it that changes the room or sends (`room.broadcast`, `room.kick`, `room.end`, ...) throws `room_call_unavailable`, which the game's logs show; reading (`room.players`, `room.roomCode`) works. A view over 1 MB as JSON isn't sent, and the game's logs say so once.
- **In the game:** `room.state` is this player's view (null until the first update), the `"state"` event hands `(state, changes)` (`changes` null after a full copy), and `room.smoothedState({ delayMs })` answers the state `delayMs` (100 by default, up to 1000) behind the room's clock, between the two updates around then: numbers blended in a straight line (integers in between come back as fractions, and an angle that wraps blends the long way), anything else as the older one had it. Predicting the player's own moves stays your game's.
- **Backed up:** a player whose connection is backed up gets nothing until they've caught up, then a full copy, so a slow spell costs one copy instead of a growing queue. There are no acknowledgements: over the room's connection a change can't be lost.
- **Where it runs:** where the state is, in your game server's sandbox on Zaisma (its time counts as the game server's CPU) and in the room on your own server. The state goes as JSON, so keep it plain; its updates count as `(state)` in `get_stats`.

### Latest-only messages

`room.broadcast`, `room.send`, `room.broadcastBytes` and `room.sendBytes` on the game server, and `room.send` and `room.sendBytes` in the game, take `{ delivery, latestKey }`:

- **`delivery: "reliable"`** (the default) reaches every player, in order.
- **`delivery: "latest_only"`** may be dropped: while a player's connection is backed up, a newer latest-only message with the same `latestKey` replaces the one waiting, and the newest goes once they catch up (oldest key first, before anything newer). For positions sent every tick, or where a player aims. A player keeps up to 64 waiting, one per key; past it, the least recently replaced is dropped.
- **`latestKey`**, up to 40 characters, says which messages replace each other, like `"position"`, and `latest_only` needs one: without it the send throws: in the game (the SDK) the error's code is `bad_send_option`, and on the game server it is a `GameServerError` with the code `bad_room_call` and the room call (like `room.broadcast`) as its field. Bytes have their own keys.
- **Zaisma rooms carry them over the WebSocket**, since Cloudflare Workers don't take WebTransport or WebRTC data channels; the same `delivery: "latest_only"` moves to real datagrams once they do, with no change to your game. **On your own server, the fast lane carries them as datagrams** (below). Anything else for `delivery` or `latestKey` throws as a missing `latestKey` does, naming what to give.

### The fast lane to your own server

`Zaisma.joinRoom({ serverUrl: "wss://play.example.com", transport: "webtransport" })` joins a room on your own server over WebTransport (HTTP/3 over UDP) instead of the WebSocket. The Node runner serves it with `--webtransport-port`, `--certificate-path` and `--certificate-key-path` (`startServer({ webtransportPort, certificatePath, certificateKeyPath })`, all three or none); any other server can speak it too. `transport` is `"websocket"` (the default) or `"webtransport"`, else the SDK refuses it with `bad_transport`; a `serverUrl` that isn't `wss://` or `https://`, and Zaisma's own rooms, use the WebSocket either way. If WebTransport isn't there, its session is refused, or it isn't up within 3 seconds (`FAST_LANE_CONNECT_TIMEOUT_MS`), the room uses the WebSocket for the rest of its life and logs one console warning; a fast lane that worked and then dropped is tried again first. `room.transport` says what the connection uses now.

The wire:

- **The session** is at `https://<server>/v1/rooms/<game>/<code>`: the `serverUrl`'s host and port, with `wss:` read as `https:`. The browser sends the page's `Origin`; check it as you do for the WebSocket. The certificate must be a real one for that name (browsers check it as for any HTTPS site).
- **One bidirectional stream**, opened by the client first, carries every frame the WebSocket carries, in order: each is `[4-byte big-endian payload length][1-byte kind: 0 text, 1 bytes][payload]`. Text is the same UTF-8: the JSON messages (`hello`, `welcome`, `probe`, `probe_answer`, ...) and `ping`/`pong`. Bytes are the same binary frames: from the room, `[1-byte sender ID length][sender ID][bytes]`; from the client, the bytes alone.
- **A datagram** is `[1-byte kind][payload]`, with the same payloads, and carries only `latest_only` sends, both ways, when it fits the session's `maxDatagramSize`; a bigger one goes on the stream. Take datagrams only from a player you let in.
- **Closing:** the session's close info carries the WebSocket's close codes and reasons (`closeCode` 4000 to 4004, as in [Close codes](#close-codes)).

A server of your own that isn't the Node runner (Rust, C++, a studio's engine) needs to: accept WebTransport sessions at that path and check `Origin`; read the hello from the stream and verify its pass against your game's keys at `https://rooms.zaisma.com/v1/pass-keys/<gameSlug>`; answer each `probe` the room protocol says to send, and every `ping` with `pong`; send the same frames on the stream, and `latest_only` ones as datagrams when they fit.

### Room error codes

A room answers a refusal with `{ type: "error", code, message }`, then closes the connection (`4001`, or `1013` for `busy`); a message it can't take gets the same `error` and the connection stays open. In the SDK they are `error.code` and the `error` event.

| Code | Meaning |
| --- | --- |
| `room_full` | The room has no space for another player. |
| `room_closed` | The room isn't taking new players (`room.setOpen(false)`). |
| `ended` | The match is over. |
| `too_big` | A message over 16 KB, or `joinData` over 4 KB. |
| `too_fast` | More messages than the room takes (30 a second, burst of 60). |
| `bad_message` | A message the room couldn't read or use. |
| `bad_pass` | The player pass wasn't accepted; the SDK gets a new one and tries once more. |
| `bad_player_token` | A game played off Zaisma sent a `playerToken` your own server didn't take (its `identifyPlayer` said no, or it takes no guests); the game gets the player a new one. |
| `no_hello` | The first message wasn't a hello with a player pass (or, to your own server, a `playerToken`). |
| `not_allowed` | Only the game server or the room's host can do that. |
| `game_unavailable` | The game can't be played right now. |
| `busy` | The room couldn't take the player right now; the SDK tries again soon. |
| `kept_out` | The player was removed for the rest of the match. |
| `refused` | The game server's `canJoin` turned the player away. |
| `room_not_running` | The room isn't running: one with nobody playing to watch, or a room Zaisma named to the player (a room link, the rooms list, a friend's Join, a move) that ended or was never opened. A code the game makes up itself still opens a new room. |
| `rented_share_used` | This player is on a rented-server network, and the share of the game's hosting such traffic gets is used; everyone else plays on. Zaisma's page tells them to turn off their VPN or sign in. |
| `hosting_paused` | The game's hosting is paused this month, or Zaisma's free room time ran out; new rooms open again when it resets or its developer adds credit and a budget. |
| `account_needed` | The game needs a Zaisma account for multiplayer, and the player is a guest. |
| `game_not_open_to_player` | The account is younger than the game's minimum age. |
| `blocked_player_here` | Someone the player blocked is in the room; `quickJoin` tries other rooms first. |
| `other_version` | The room runs another version of the game (see Updates above). |
| `spectators_full` | The room takes no more spectators. |
| `spectator_cannot_send` | A spectator tried to send to the room. |
| `already_playing` | A player in the room tried to watch it too. |
| `bad_origin` | The connection didn't come from the game's own page. |
| `send_queue_full` | The SDK's own: more than 60 sends waited while it reconnected, so the oldest were dropped. |
| `chat_not_here` | A chat message reached a room whose server doesn't take chat (an older runner). |
| `chat_not_allowed` | `room.chat` from a guest, or a player whose chat is paused or removed (`room.canChat` is `false`). |
| `chat_empty` | `room.chat` with nothing but spaces. |
| `chat_too_long` | `room.chat` over 2000 characters. |
| `chat_too_fast` | More than 20 chat messages in 10 seconds from one player. |
| `voice_not_here` | A voice message reached a room whose server doesn't take voice (your own server: voice goes through a ticket, see Voice). |
| `microphone_refused` | The SDK's own, as the room's `error` event: `room.voice.join` couldn't use the microphone (the player or the browser said no, or the game's `microphone_enabled` is off), so the player joined to listen. |
| `voice_not_allowed` | `room.voice.join` from a spectator. |
| `voice_unavailable` | Voice couldn't start or connect: try again. |
| `voice_ticket_required` | `room.voice.join` in a room on your own server without a ticket from that server. |
| `voice_ticket_refused` | A voice ticket for another player, channel or game, expired, or signed with another secret. |
| `bad_voice_call` | The SDK's own: `room.voice.setSpeakerVolume` or `room.voice.setSpeakerPan` with a player ID, volume or position that isn't one. |
| `bad_typing` | The SDK's own: `room.setTyping` with something other than `true` or `false`. |
| `bad_region` | The SDK's own: a `region` that isn't a continent code (`"AF"`, `"AN"`, `"AS"`, `"EU"`, `"NA"`, `"OC"` or `"SA"`). |
| `bad_idle_timeout` | The SDK's own: an `idleTimeoutSec` that isn't from 30 to 86400. |
| `bad_transport` | The SDK's own: a `transport` that isn't `"websocket"` or `"webtransport"`. |
| `zaisma_rooms_not_used` | The SDK's own: the game doesn't use Zaisma rooms, so there are none to join or list. |
| `no_online_play_in_preview` | The SDK's own: the game is a preview of a version players don't have yet, or a tester link to one, which never plays online, so a test build never reaches live rooms. Test online play with `npx @zaisma/cli play-locally`, or publish the version and play it through a tester link (`add_tester_link`): on a private game of its own, if players shouldn't have it yet. A draft or private game's own page plays its live version online for its developer. |

### Close codes

| Code | Why | What the SDK does |
| --- | --- | --- |
| `4000` | The match ended (`room.end`, or Zaisma ending it) | Stops: `connectionStatus` `"closed"`, after the `ended` event with its `endReason` |
| `4001` | The room refused the player (an `error` with the code comes first, like `room_full`, `bad_origin` or `game_unavailable`), removed them (`room.kick`), or they joined from another tab (reason `Joined from somewhere else`) | Stops: `connectionStatus` `"closed"`; for a join from another tab, after the `replaced` event, `{ message }`, and the player's leaving as `left` tells it, since the other tab plays on in the room |
| `4002` | The seat held for a player who walked away ran out | `connectionStatus` `"closed"`; waits for the player to come back, then the `back` event with `isSeatHeld: false` |
| `4003` | The connection stopped answering probes or fell too far behind | Reconnects by itself, as a dropped player |
| `4004` | The match switched to a version published `"now"` or `"at_once"` that changed the game's files, or couldn't take over with connections open | The page reloads the game at the new version (`isReloading`), or it reconnects by itself |
| `4005` | The SDK's own: the browser kept the page as the player left it (its back-forward cache), so the room counts the connection as dropped, not left | Reconnects by itself when the page is shown again |
| `1012` | The Node runner is restarting | Reconnects by itself, as a dropped player |
| `1013` | Zaisma rooms are busy (an `error` with `busy` comes first) | Reconnects by itself, after half a second at least, waiting longer each try |

Any other close (a network drop) reconnects by itself too.

### Room events

Every event the game's room object has, and what its listener gets. Within v1, events and error codes only grow, so keep a `default` for ones you don't know.

A `message` or `bytes` event that comes before the game listens for it (one the game server sends in `onJoin`, say, before the game's `room.on("message", …)` runs) isn't lost: the room holds it and hands it to the first listener as it's added, in order, up to 200 of each kind (past that the oldest goes, and the console says so once).

| Event | Listener gets |
| --- | --- |
| `message` | `(message, fromPlayerId)` |
| `bytes` | `(bytes, fromPlayerId)` |
| `state` | `(state, changes)` |
| `players` | `(players)`, each `{ id, name, kind, awayReason }` |
| `connectionStatus` | `(connectionStatus)` |
| `settings` | `{ isListed, isOpen, friendJoinsEnabled, name, labels, spectatorCount }` |
| `ended` | `{ message, endReason }`: `game`, `no_players`, `hosting_paused`, `kept_room_deleted`, `game_unavailable` or `game_server_stopped` |
| `replaced` | `{ message }`: the same player joined this room from somewhere else (another tab or device), which took over; this tab's room closes after it |
| `ending` | `{ endsAt }` |
| `endingCancelled` | `()`: the end `ending` announced is off, since the game's hosting started again; `room.endsAt` is `null` |
| `kicked` | `{ message, isKeptOut }` |
| `chat` | `{ fromPlayerId, text, hasSwearing, hasSlur, sentAt }`: another player's chat line (see Chat) |
| `typing` | `{ playerId, isTyping }`: another player started or stopped typing a chat message; `room.typingPlayerIds` says who is now (see Chat) |
| `move` | `{ roomCode, follow(), join(joinOptions) }` |
| `moved` | `{ roomCode, fromRoomCode }` |
| `idle` | `{ idleStatus, answerTimeoutSec }` |
| `away` | `{ awayReason, seatHoldDurationSec }` |
| `back` | `{ roomCode, isSeatHeld, rejoin() }` |
| `muted` | `(playerIds)` |
| `error` | `{ code, message }` |
| `versionUpdate` | `{ versionId, appliesAt, isReloading }` |
| `versionUpdated` | `{ versionId }` |
| `roomMessage` | `{ message, senderKind, fromRoomCode, sentAt }`: a room message for a room whose game server has no `onRoomMessage` (see Reaching live rooms) |
| `speaking` | `{ playerId, isSpeaking }`: a voice started or stopped speaking, this player's own included (see Voice) |
| `voiceSpeakers` | `{ playerIds }`: whose voices reach this player now changed |

The SDK and rooms say which messages they speak with `protocolVersionNumber` (1): the SDK sends it in its hello, and the welcome answers the room's. A room skips a message type it doesn't know, so a newer SDK still plays in an older room.

## Sign in with Zaisma

Players sign in to your own site, server or app with their Zaisma account, and you know them by the same player ID your games see. It's standard OpenID Connect (the authorization code flow), so any OpenID Connect library works: point it at the issuer `https://zaisma.com`, which publishes everything else at `https://zaisma.com/.well-known/openid-configuration`.

| Call | What it does |
| --- | --- |
| `GET /sign-in-apps` | Your sign-in apps: `{"id", "name", "kind", "redirect_urls", "issuer_url", "created_at", "updated_at"}`. |
| `POST /sign-in-apps` | Make one: `{"name", "kind", "redirect_urls"}`. Up to 20. Answers with the `sign_in_app` and, for a confidential app, its `client_secret`, shown only this once (`null` for a public app). |
| `PATCH /sign-in-apps/:id` | Change `name` or `redirect_urls` (the whole list), or `{"replace_client_secret": true}` for a new secret, answered once as `client_secret`; the old one stops working at once. |
| `DELETE /sign-in-apps/:id` | Delete one for good, with every player's yes to it; answers `removed_sign_in_app_id`. |

- **The app's `id`** (`sign_in_app_…`) is its OAuth `client_id`.
- **kind:** `confidential` for a site or server that keeps the client secret on its server (sent by HTTP Basic or as `client_secret` in the form); `public` for a page, phone or desktop app with no server, which has no secret and must use PKCE (`code_challenge_method=S256`). PKCE works for confidential apps too.
- **redirect_urls:** 1 to 10 exact URLs your library's callback lives at: https, or `http://localhost` for development, no `#fragment` and no wildcards. The `redirect_uri` a sign-in sends must be one of them, exactly.
- **name:** what players see on the one-time consent page, with your account's name as the developer and the address they go back to. It can't say Zaisma.
- **Scopes:** `openid` (the player ID) and `profile` (the player's name and username). Ask for `"openid profile"`. Zaisma never shares an email, an age or anything else on the account, so `email` and other scopes are refused with `invalid_scope`.
- **What you get:** an ID token (RS256, keys at `/.well-known/jwks.json`, more than one so the next is out ahead of signing anything: pick by the token's `kid`, as OpenID Connect libraries do, and never pin one) with `sub` (the player ID, a `player_…` ID, the same as in their player passes and `GET /players/:player_id`), `name` and `preferred_username` (their Zaisma username) with the profile scope, `nonce` when you sent one, and `auth_time`; and an access token for `/oauth/userinfo`, which answers the same `sub`, `name` and `preferred_username`. Both last an hour; there are no refresh tokens, so keep your own session.
- **Players decide:** the first sign-in to an app asks the player; later ones go straight back. Players see the apps they signed in to on their account page and can remove any, which stops `/oauth/userinfo` for that app at once. `prompt=none` answers `login_required` or `consent_required` instead of showing a page, and `prompt=consent` asks again. Codes work once, for 2 minutes. Deleting an account removes the player's yeses; deleting yours removes your apps.

## Link-out listings

A browser game that plays on another site (itch.io, your own site, another web portal) can be listed on Zaisma as it is: set `link_out_url` on `create_game` or `update_game` (`PATCH /games/:slug`) to the https page it plays on, or fill in Plays on another site on the game's Links in the dashboard. Free, no cut.

- **Its page and cards:** a full game page like a hosted game's (cover, gallery, favorites, What's on, the same lists and search, ranked by what players do on Zaisma), but it never says Play. Its cards carry a leaving mark and the site in their tag's place, and its page says where it plays and that Zaisma hasn't reviewed it, with Visit <site> instead of Play. Visit opens a stop sheet with the full address and what Zaisma doesn't check there; its Open opens the site in a new tab. It's never embedded. A listed game still needs a gallery picture.
- **Browser games only:** store pages (Steam, the app stores, console stores), payment and video pages and downloads are refused with `link_out_not_browser`. A Steam game comes in as a hosted web build instead.
- **Who it opens for:** `link_out_who_can_open` answers `everyone` (anyone may open it, guests and under-18 accounts too), `waiting_for_standing` (a site other than itch.io, Newgrounds or Game Jolt waits for your account's standing, `get_access`; until then it's off lists and its page shows players nothing) or `nobody` (its site is flagged). A game for 16 and up opens only for signed-in players that old.
- **Checks:** the site is checked against Cloudflare's malware and phishing list when it's set and every day; a flagged site takes the listing down (`link_out_review_reason` `link_flagged`) until it's clean. A report that the site is harmful, or for malware, child safety or illegal content, holds the listing until a person at Zaisma looks.
- **Hosting it here:** upload a version and publish it. The listing becomes a game hosted on Zaisma with the same page, link, favorites and pictures, and `link_out_url` goes back to `null`. A game with a live version can't link out (`game_hosted_here`).
- **While it's a listing**, settings only a hosted game uses are refused with `hosted_only_setting`: `full_game_item_name`, `demo_game_slug`, `full_game_link_name`, a `multiplayer_mode` other than `none`, `own_server_urls` and `account_requirement` `multiplayer`. `null` removes the listing.

## Registered links

The sites a game opens: its store, Patreon, Ko-fi, Steam page, Bitcoin page or Discord. Games can't open pages themselves (their frame doesn't allow it), so a game opens one of its registered links with `Zaisma.links.open(link_name)`, right after the player taps or presses a key in it, and the game page shows a card over the game's top corner: "You're leaving Zaisma", the game's name, the full address, **Open <site>** and **Stay**. The game keeps running behind it and hears `"opened"` or `"stayed"`. A tick on the card opens that site straight away from then on, in that browser. See `Zaisma.links` in the SDK's reference (`_zaisma/v1.d.ts`).

They're part of the game (`links` on the game, set with `PATCH /games/:slug` or `update_game`): up to 20, the whole list each time, `[]` for none, live at once with no approval, and kept in the game's history. Each is `{"link_name", "destination_url", "is_on_game_page"}`, and answers add `who_can_open` and `review_reason`:

- **link_name:** what the game opens it by, like `store`: up to 32 lowercase letters, digits and underscores, starting with a letter, each its own.
- **destination_url:** the whole `https` address, up to 500 characters. The whole opened address is at most 2,000 characters and each parameter name at most 100. The game can add a path and query parameters under it when it opens the link (`Zaisma.links.open("store", { path: "/buy", queryParameters: { item: "sword" } })` opens `https://kit.itch.io/sky-hopper/buy?item=sword` from `https://kit.itch.io/sky-hopper`), so a store can tell what was bought and by whom; never another site, a path outside the link's, or a parameter the address already sets. No link shorteners (bit.ly and others), IP addresses, user names in the address (`user@`) or Zaisma's own domains.
- **is_on_game_page:** the game page shows it too, as a button under the game's details in its site's own look (Steam, itch.io, Discord, YouTube, X, Bluesky, Reddit, TikTok, Instagram, Patreon, Ko-fi, GitHub, Kickstarter, the App Store, Google Play, Twitch and Gumroad; any other site shows its address). A Steam store page says "Wishlist on Steam". It shows only to players it opens for (`who_can_open`), and goes straight to the site.
- **who_can_open:** `everyone` when it's on a trusted domain (below), `signed_in_adults` for any other site once your account's standing opens links to other sites, `waiting_for_standing` for any other site until then, `nobody` when its site is flagged. A link waiting for standing is kept, and opens for signed-in adults the day your account is established or has a card that paid Zaisma or a Stripe account that can take payments (see Standing). Anyone a link doesn't open for sees only "This link can't be opened here." with Back to the game, never why, and the game hears `"stayed"`, the same as for Stay, so it never learns anyone's age.
- **review_reason:** `link_flagged` when Cloudflare lists the link's site for malware or phishing (its security resolver, 1.1.1.2), else `null`. Every site is checked when it's added and again every day, for every player whatever their age; a flagged link opens for nobody and shows as a `link_flagged` alert, and opens again once its site is off the list.

**Trusted domains** are well-known store, payment and video sites where strangers can't message players: itch.io, store.steampowered.com, gumroad.com, apps.apple.com, play.google.com, patreon.com, ko-fi.com, paypal.com, paypal.me, buy.stripe.com, checkout.stripe.com, donate.stripe.com, strike.me, getalby.com, coinos.io, geyser.fund, pay.zaprite.com, checkout.opennode.com, youtube.com and youtu.be, each with the names under it (`kit.itch.io`). The list lives in `TRUSTED_LINK_DOMAINS` (`packages/core/src/links.ts`). Chat apps and social networks with private messages (Discord, Telegram, WhatsApp, Snapchat, Instagram, TikTok) are never on it. To ask for another domain, post in the forum (category `pages`).

On your own site there's no Zaisma page, so the SDK opens the address the game gives as `ownSiteUrl` straight away.

## Demos

A playable web demo of a game sold on Steam or any other store (itch.io, the App Store, Google Play, your own shop): a game hosted here like any other, with rooms, saves and everything else, whose full game is one of its registered links. Upload the demo's web build, register the full game's store page in `links`, then name it: `update_game` with `{"full_game_link_name": "steam", "full_game_release_status": "coming_soon"}`. Unreal Engine's web build (5.9 and newer) can be a demo here too; it plays in Chrome and Edge, and the game page tells Safari, Firefox and iPhone players it needs one of them. An engine that can't make a web build can't have a demo here.

- **What players see:** a Demo label on its card and page, and Browse's Demos (`/games?kind=demo`), ranked by players like every game. Its page puts **Play demo** first and the full game's button beside it: "Wishlist on Steam" for a Steam store page, "Full game on <site>" for others; its facts say "Coming to Steam" with `full_game_release_status` `coming_soon` and "On Steam" with `released` (the default). The button shows only to players the link opens for (`who_can_open`, above) and opens the store in a new tab.
- **The end of the demo:** the game calls `Zaisma.demo.end()` and Zaisma shows its own card over the game, the same in every demo: the demo's over, the full game's button, Play again (the game from its start) and Favorite. Closing it, the game hears `"closed"`. Off Zaisma there's no card (`not_on_zaisma`): draw your own end screen and open the full game with `Zaisma.links.open`. See `Zaisma.demo` in the SDK's reference.
- **Counted:** presses on the full game's button, on the page and on the end card, in `get_stats`' `full_game_presses` (`page_press_count`, `end_card_press_count` and `days`), never who pressed, and never your own presses. Zaisma never counts wishlists or sales: the store does.
- **Steam's reports:** the full game's Steam link carries Zaisma's tag, `utm_source=zaisma&utm_medium=demo&utm_campaign=<the demo's slug>`, so Steam's UTM analytics show the visits and wishlists from Zaisma. `steam_link_tag_url` is the exact address Steam gets; `steam_link_tag_enabled` `false` turns the tag off.
- **What can't be a demo:** a game that sells itself (`full_game_item_name`), a link-out listing, or a game a paid game here already names as its demo (`bad_full_game_link`). The full game's link stays while it's named (`full_game_link_in_use`): name another, or `null`, in the same call.
- **A paid game here** can name its free demo instead (`demo_game_slug`, see "Sell your game once"): that demo is a demo too, with the paid game as its full game.

## Secrets

Tokens and keys a game's own game server needs, like a Discord webhook URL, a GitHub token or a payment provider's secret key: set per game, read by the game server as `server.secrets.<name>` (in `onRequest` and `onSchedule`) and `room.secrets.<name>` (in rooms), and never shown again, to you or anyone. It calls other servers with plain `fetch()` on the hosts in `game_server_allowed_hosts` (above). See "Calling other servers, with secrets" in the README.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/secrets` | The game's `secrets`, by name, each `{"name", "set_at"}`: never the value. |
| `PUT /games/:slug/secrets/:secret_name` | Set one, replacing any of that name: `{"secret_value"}`. Answers the `secret` and `next_steps`. |
| `DELETE /games/:slug/secrets/:secret_name` | Delete one. Answers `deleted_secret_name` and `next_steps`. |
| `POST /games/:slug/ticket-secret` | A new ticket secret for the game, answered once as `ticket_secret` (with `next_steps`) and never again: its own server signs voice tickets with it (see Voice). A new one replaces the old at once, and tickets signed with the old stop working. `GET /games/:slug` says `has_ticket_secret`. Needs `game_access` write. |

- **Names** are like environment variables: capitals, digits and underscores, starting with a capital, up to 64 characters (`DISCORD_WEBHOOK_URL`). **Values** are text, up to 8 KB; put several values in one as JSON text if you like. Up to 50 a game.
- **When it changes:** requests and schedules use the new value from their next call; running rooms get it within a minute.
- **Who can use them:** they're kept away from players, the dashboard, the API and Zaisma's own database listings, but the game server's code reads them, so anyone who can publish the game's code can use them (a `publish` key too). Never put one in the game's own files: players can read those.
- **On your own server** the Node runner's `server.secrets` is its environment variables, so set the same names there.
- A key reads the names with `game_access` `read` and sets and deletes with `write`.

## Items and purchases

What a game sells or grants, kept by Zaisma under names the game picks, and every purchase and grant of them with a signed receipt. Zaisma takes no cut: the price a game shows is what the player pays, tax included, and players buy through Zaisma's buy sheet, paying the developer's own Stripe account (see Selling with the buy sheet). Grants need no Stripe account, so a game can try owned items, receipts and passes before one is connected.

### Sell your game once

A game can sell itself once, the way a PC or console game does, as well as or instead of items inside it. Make the item that is the game, permanent and content, with a price (`set_item`, after `set_purchase_settings` states the refund policy), then name it on the game: `update_game` with `{"full_game_item_name": "full_game"}` (`PATCH /games/:slug`, which needs `purchase_access` `write` for it).

- **What players see:** the game's cover carries its price as a tag, and its page shows **Buy** and the price where Play is, in the same buy sheet as purchases inside games (a guest makes an account in it: guests buy items, never a game itself). Once bought, Buy turns into Play. Browse filters by price range. The full game isn't an in-game purchase, so a paid game selling nothing else says "No in-game purchases".
- **Who plays:** players who own it, you, and your tester links. Only accounts buy a game itself, so a paid game needs an account for the whole game: setting `full_game_item_name` sets `account_requirement` to `whole_game`, and any other `account_requirement` while it's set is refused with `account_requirement_locked`. Play, the game's files, player passes and rooms all turn away everyone else (`full_game_not_owned`), on Zaisma's side, so it doesn't depend on the game.
- **Bought means kept:** owners still play after you make the game unlisted, private or a draft. A takedown still ends it.
- **The game sees it as any item:** `Zaisma.items.owns("full_game")`, `player.ownedItemNames`, a receipt, refunds and grants (a backer gets the game by `grant_item`) all work as for other items.
- **Not on sale right now:** take the item's price off (`set_item` with `price_minor_units` `null`) and the page says "Not on sale right now"; owners keep playing. The item stays permanent and content, and stays, while it's named (`full_game_item_in_use`): set `full_game_item_name` `null` first to make the game free to play again.
- **A demo** is another of your games, free to play, that the page links as **Play the demo**; the demo's page links back as **Full game**. Set it with `demo_game_slug` (`bad_demo_game` for a game that isn't yours, is this one, or sells itself too). Progress doesn't carry over.
- **Add-ons on the game page:** any game's page can sell the items you pick beside Play, under **Add-ons** (an expansion, a supporter pack): `set_item` with `is_on_game_page` `true`. A consumable bought there reaches the game the next time the player plays, as any purchase not yet handed over.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/items` (`list_items`) | The game's `items` by `item_name`, its `refund_policy`, `refund_policy_text`, `own_payment_categories` and `purchase_delivery`, and the `purchase_label` they make. |
| `PUT /games/:slug/items/:item_name` (`set_item`) | Make or replace one item, whole: `{"title", "description", "item_kind", "item_category", "price_minor_units", "currency_code", "local_prices", "is_on_game_page"}`, every key every time, and `"image_id"` and `"square_image_id"` for its pictures (left out, they stay as they are). Answers the `item` (201 when it's new) and `next_steps`. |
| `DELETE /games/:slug/items/:item_name` (`remove_item`) | Remove one nobody bought or was granted. Answers `removed_item_name` and `next_steps`. |
| `PATCH /games/:slug/purchase-settings` (`set_purchase_settings`) | `refund_policy`, `refund_policy_text`, `own_payment_categories` and `purchase_delivery` (`game`, `game_server` or `own_server`: where the game's purchases are delivered, see Getting purchases to your game); leave out what stays. Answers them with the `purchase_label` and `next_steps`. `no_game_server` for `game_server` on a game with no game server. |
| `POST /games/:slug/purchases` (`grant_item`) | Grant an item: `{"player_id", "item_name", "item_count", "game_account_id"}`. Answers the `purchase` with its `receipt`, `is_already_owned` and `next_steps`. |
| `GET /games/:slug/purchases` (`list_purchases`) | Purchases and grants, newest first, 100 at a time (`next_cursor`), each with its `receipt`; filter with `player_id`, `item_name`, `purchase_source` and `purchase_status`. |
| `GET /games/:slug/purchases/:purchase_id` (`get_purchase`) | One `purchase`, with its `receipt`. |
| `POST /games/:slug/purchases/:purchase_id/refund` (`refund_purchase`) | Take a grant back, or refund a sale (`purchase_status` `refunded`). A sale refunds through the developer's Stripe account: the rest of it by default, or `{"amount_minor_units"}` of it (see Selling with the buy sheet). |
| `POST /games/:slug/purchases/:purchase_id/handled` (`mark_purchase_handled`) | Say your own server took a purchase (`purchase_delivery` `own_server`): a `completed` one gets `handled_at`, a `refunded` or `charged_back` one `refund_handled_at`. Answers the `purchase`. `already_handled` when it was; `no_purchase` for one that is `pending` or `failed`. |
| `GET /games/:slug/players/:player_id/items` (`get_player_items`) | The permanent items a player owns in the game, and their purchases still to hand over: `{"player_id", "owned_item_names", "unhandled_purchases"}`. `owned_item_names` is what their next pass lists; `unhandled_purchases` are their `completed` purchases not yet handled, and ones refunded or charged back after being handled whose refund isn't told yet, each with its `receipt`, oldest first, at most 50 purchases and 50 refunds. |

- **is_on_game_page:** `true` sells the item on the game page too, under Add-ons, as well as in the game; `false` (an item file that leaves it out) only in the game.
- **An item** is `permanent` (owned for good, on every device: a skin, an expansion) or `consumable` (delivered once, then the game keeps count: a revive, coins), and says what it is with `item_category`: `cosmetic` (only how things look), `gameplay` (helps you play), `content` (more of the game) or `currency` (in-game money). Its `item_name` is 1 to 40 lowercase letters, digits, underscores and hyphens; `title` up to 60 characters and `description` up to 300. Up to 1,000 a game.
- **An item's own pictures** are a wide one and a square one: images of kind `item_picture` and `square_item_picture` (`POST /games/:slug/images?kind=item_picture`), whose `id`s `set_item` takes as `image_id` and `square_image_id`. Zaisma shows the one that fits each window: the wide one across the buy panel, the square one on narrow screens, in Add-ons and in the player's Wallet. With one, it stands in for the other; with neither, the game's cover shows. Clear them with `null`. A game keeps up to 2,000.
- **Prices** are in the currency's smallest unit (`price_minor_units`: 199 for $1.99, 300 for ¥300), in a `currency_code` written lowercase as Stripe writes it (`usd`, `eur`, `brl`), at least Stripe's minimum for that currency (50 cents; `price_too_low` under it). `local_prices` sets the price in up to 40 other currencies, as `[{"currency_code", "price_minor_units"}]`: a player pays in their country's currency when the game set one, else the main price. Prices pick by country, never by browser language. Under 2 dollars, euros, pounds or Canadian or Australian dollars, `card_fee_note` says about how much reaches you after card fees. `price_minor_units` and `currency_code` `null`: an item that's only granted, or no longer sold.
- **The refund policy** comes first: a game states one before anything goes on sale (`refund_policy_needed`). `no_refunds`, `unused_within_14_days`, `within_14_days`, or `own_words` with the policy in `refund_policy_text` (up to 600 characters, no links or contact details).
- **The label** (`purchase_label`, on the game too) is what the game page says the game sells: the categories of its items with a price, plus what it sells through its own payments (`own_payment_categories`, with `has_own_payments`). It comes from the items, so it can't drift; a grant-only item isn't in it.
- **A purchase** is `{"id", "item_name", "item_kind", "item_count", "purchase_source", "purchase_status", "player_id", "game_account_id", "paid_minor_units", "currency_code", "refunded_minor_units", "purchased_at", "refunded_at", "handled_at", "refund_handled_at", "receipt"}`. `purchase_source` is `sale` or `grant`; `purchase_status` `pending`, `completed`, `failed`, `refunded` or `charged_back`. `paid_minor_units` is what the whole purchase paid, in `currency_code` (`null` for a grant), apart from the item's price. A deleted game's purchases stay in its players' history, and their Download your data, under the game's name. `game_account_id` is your game's own ID for the player's account in your system, given back as you sent it. `refunded_at` is when the item was taken back, a full refund or a chargeback, and `null` otherwise: a partial refund shows only in `refunded_minor_units` and leaves the item owned, so test `purchase_status` for what the player owns. `handled_at` is when the game, its game server or your own server took the purchase (`purchase_delivery`), and `refund_handled_at` when it was told the purchase was refunded or charged back; `null` until then, and `refund_handled_at` for a purchase never refunded.
- **Grants** go to accounts, and to guests who bought (their player ID lasts in their browser); other guests' player IDs last only for their pass (`no_player`). A permanent item a player already owns answers the purchase that owns it with `is_already_owned: true`, also when two grants of it arrive at once; a consumable is granted as many times as asked, `item_count` up to 1,000 each.
- **Receipts** are JWTs with their own signing key, published at their own address (`https://rooms.zaisma.com/.well-known/receipt-jwks.json`), apart from each game's pass keys at `/v1/pass-keys/<gameSlug>`, and kept there for good, so a receipt never expires and a receipt key can never sign a pass. A game server checks one in one call, with no keys to fetch: `await room.verifyReceipt(receipt)` in a room, or `await server.verifyReceipt(receipt)` in `onRequest`, `onSchedule` and `onWebhook`, the same in Zaisma rooms and on your own server. It answers the claims or throws an error whose `name` is `"ReceiptError"` and whose `code` says why (check `error.name`, not `instanceof`: in Zaisma rooms it isn't your copy's class): `malformed`, `unknown_key`, `bad_signature`, `expired`, `wrong_game`, `wrong_issuer`, `wrong_kind` (a pass) or `wrong_version`. Any other error means the check couldn't run just now (keys that didn't load, a time-out): try again later rather than refusing the purchase. Elsewhere, `verifyReceipt(receipt, keys, { gameSlug })` from `@zaisma/game-server` does the same with the receipt JWKS's keys (`issuerUrl` defaults to `RECEIPT_ISSUER_URL`, `https://rooms.zaisma.com/receipts`). The Node runner fetches them by itself, from `/.well-known/receipt-jwks.json` at its `--issuer-url`. A receipt can't pass for a pass: its header says `typ` `receipt+jwt` and its issuer is `https://rooms.zaisma.com/receipts`, so `verifyPass` and any JWT library checking the pass issuer refuse it. Its claims: `receipt_version_number` (1), `purchase_id` (`jti` too), `purchased_at`, `purchase_status`, `sub` (the player), `aud` (the game), `item_name`, `item_kind`, `item_count`, `purchase_source`, `paid_minor_units`, `currency_code`, `game_account_id` and `iat` (when it was signed). Each read signs it again with the purchase's current `purchase_status`, so one fetched after a refund says `refunded` or `charged_back`: deliver only on `completed`, once per `purchase_id`, and never compare receipt strings. New `item_kind`, `purchase_source` and `purchase_status` values and new claims may come within version 1; skip what you don't handle.
- **Owned items in the pass:** an account's pass, and a guest's who bought, lists the permanent items it owns in the game as `owned_item_names` (`[]` for other guests and when it owns none), so a game server sees them on connect without calling Zaisma: `player.ownedItemNames`, the same in Zaisma rooms and on your own server, left out when the player owns none (read it as `player.ownedItemNames ?? []`). Players' games never see what other players own. In the game, `Zaisma.items.owns(item_name)`, `Zaisma.items.owned()` and `Zaisma.items.list()` (the items for sale at the price this player pays, with `priceText`).
- **Nothing sold is random,** and real prices show beside coin prices: paid random rewards, and bought coins priced with no real price beside them, break the content rule `purchases`, which goes by player reports (see The fixed checks are the review).
- A key reads items and purchases with `purchase_access` `read` (read, upload and publish keys) and changes them with `write` (full keys).

### Signature methods

Passes and receipts are signed with Ed25519 (`alg` `EdDSA`) today. A server should take a second, post-quantum method now, so it keeps working if Zaisma moves to it: ML-DSA-65 (`alg` `ML-DSA-65`, FIPS 204, for JWTs RFC 9964). Nothing is signed with it yet, and the claims, `typ` and addresses stay the same.

- **`@zaisma/game-server` from 1.65.0** takes both, in `verifyPass`, `verifyReceipt` and the Node runner, with nothing to set. ML-DSA-65 needs Node 24.7 or newer (from 2.0.0 the runner refuses an older one at its start, `needs_newer_node`) or, in a Worker of your own, the `webcrypto_modern_algorithms` compatibility flag. On a runtime without it, a pass signed that way throws an error that isn't a `PassError`. Zaisma rooms need nothing.
- **A server in another language** finds the key by the token's `kid` and checks with the method that key is for. An Ed25519 key is `{"kty": "OKP", "crv": "Ed25519", "x", "kid"}`; an ML-DSA-65 one is `{"kty": "AKP", "alg": "ML-DSA-65", "pub", "kid"}`, with `pub` the 1,952-byte public key in base64url. The signature is the 3,309-byte pure ML-DSA-65 signature (empty context) of `<header>.<claims>`.
- **Never let the token choose the method.** Refuse one whose `alg` isn't its key's, and one whose `kid` isn't in the list. The list says what's trusted: fetch it at least hourly, keep no copy for good, skip a key of a kind you don't know instead of refusing the whole list, and expect one kind to disappear from it. A receipt your server kept may stop checking then: the same purchase, read again, carries one that does.
- **Leave room.** A pass grows by about 4.3 KB with ML-DSA-65. A pass is at most 96 KB, so a limit of your own below that (a header, an address) may be too small: send it in a message or a request's body, as the SDK does.
- **Try it:** `npx @zaisma/cli play-locally --post-quantum` signs the bench's passes and receipts with ML-DSA-65 and publishes their keys at its own rooms address, at the same paths as Zaisma's.

### Getting purchases to your game

Every purchase and grant reaches the game exactly once, wherever the player buys: the buy sheet, `grant_item`, or a refund. `purchase_delivery` in the purchase settings (`PATCH /games/:slug/purchase-settings`, MCP `set_purchase_settings`) says where, and each purchase carries `handled_at` once it was taken (and `refund_handled_at` once a refund was told). A refund is delivered only for a purchase that was handled first. Whatever the delivery, every purchase and refund also goes to your webhooks as `purchase_completed` and `purchase_refunded` (see Webhooks), with the `purchase`, its `receipt` and its `game_account_id`.

| `purchase_delivery` | Who takes the purchase | Who marks it handled |
| --- | --- | --- |
| `game` (the default) | The game itself, in the player's browser: `Zaisma.items.on("purchase")` and `on("refund")`. For a game with no server. | The game, with `Zaisma.items.markHandled(purchase.id)`. |
| `game_server` | The game server's `onPurchase` and `onRefund`, in the room the player is in. For a game whose rooms keep the inventory. | The room, when the hook returns. |
| `own_server` | Your own backend, from the receipt the game sends it. For a game whose own accounts hold what players own. | Your backend, with `POST /games/:slug/purchases/:purchase_id/handled` (MCP `mark_purchase_handled`). |

**`game`.** Once the game listens, the SDK fires `purchase` for each completed purchase not yet handled and `refund` for each one taken back after it was handled, and fires again after each new purchase. The game marks it handled first, then hands it over: a second tab or device that has the game open gets `already_handled` and skips it, so it's handed over once. `Zaisma.items.unhandled()` lists the waiting ones, oldest first, at most 50 purchases and 50 refunds at a time (`[]` for guests, who buy nothing).

```js
Zaisma.items.on("purchase", async (purchase) => {
  await Zaisma.items.markHandled(purchase.id); // already_handled: another tab took it, so this one skips it
  if (purchase.itemName === "revive") addRevives(purchase.itemCount);
});
Zaisma.items.on("refund", async (purchase) => {
  await Zaisma.items.markHandled(purchase.id);
  if (purchase.itemName === "revive") removeRevives(purchase.itemCount);
});
```

`markHandled` fails with `bad_purchase_id`, `no_purchase` (not this player's, or not paid), `already_handled` (another tab or device took it first: don't hand it over twice), `handled_by_server` (the delivery isn't `game`) and `slow_down`.

**`game_server`.** The game server's `onPurchase(state, player, room, purchase)` and `onRefund(state, player, room, purchase)` run in the room the player is in: on every join, and right after a purchase (the game's SDK tells the player's rooms to look). `purchase` is the purchase in camelCase (`id`, `itemName`, `itemKind`, `itemCount`, `purchaseSource`, `purchaseStatus`, `gameAccountId`, `paidMinorUnits`, `currencyCode`, `purchasedAt`, `refundedAt`, `receipt`). The purchase is marked handled when the hook returns, and when it throws it isn't: the error shows with the game server's others in the stats, and it comes again at the player's next join. A room that has neither hook takes no purchases. Guests own nothing, so they get none. `game_server` on a game with no game server answers `no_game_server`.

```js
// zaisma-server.js: revives are kept in the player's state
export default {
  onPurchase(state, player, room, purchase) {
    if (purchase.itemName !== "revive") return;
    state.players[player.id].reviveCount += purchase.itemCount;
  },
  onRefund(state, player, room, purchase) {
    if (purchase.itemName !== "revive") return;
    const kept = state.players[player.id];
    kept.reviveCount = Math.max(0, kept.reviveCount - purchase.itemCount);
  },
};
```

On your own server, the Node runner runs the same hooks. It needs `ZAISMA_KEY` set to an API key with `purchase_access` `write` for the game (or `zaismaKey` in `startServer`), and doesn't start without it when the game server has `onPurchase` or `onRefund`: it reads each player's `unhandled_purchases` and marks them handled through the developer API, so a purchase comes once across restarts and Zaisma's own rooms. It only takes purchases while the game's `purchase_delivery` is `game_server`. A message from a game telling it to look (`zaisma:purchase`) must carry the purchase's `receipt`, which the runner checks first.

**`own_server`.** The game sends your backend the `receipt` of a purchase (from `Zaisma.items.unhandled()`; your backend also gets it from the `purchase_completed` webhook), and your backend checks it with `verifyReceipt` (see Receipts above), credits the account named in `game_account_id` once per `purchase_id`, and calls `mark_purchase_handled`. A refunded or charged-back purchase is told the same way once your backend has taken back what it should (`refund_handled_at`). The webhook events carry `game_account_id` for games with their own accounts, so your backend can credit them even when no game is open. `GET /games/:slug/players/:player_id/items` lists what's still waiting.

### When Zaisma covers your game

Zaisma puts nothing over a running game by default, but the player can open the guide beside it (the Z in the corner, or holding Esc for half a second) or one of its sheets (buying, Report), and a notice can come along the game's top edge (Still there?, Keep your progress). The SDK says when, so a game can pause or hold its input:

- `Zaisma.page.coveredBy` is `"sheet"` while one of Zaisma's sheets is open over the game: the player is busy with it, so pausing makes sense. While a sheet is open, Still there? waits, since the player is there, and a pointer the game locked (`requestPointerLock`) is let go so the sheet can be pressed, whether or not the game uses the SDK: ask for it again on the player's next press.
- `"card"` while one of its cards is over the game's corner: the game stays in view and playable.
- `null` otherwise, and always outside Zaisma's page (your own site, `play-locally`).

`Zaisma.page.on("coveredBy", (coveredBy) => …)` hears each change (a wrong event name fails with `unknown_event`):

```js
Zaisma.page.on("coveredBy", (coveredBy) => {
  if (coveredBy === "sheet") pauseGame();
  else resumeGame();
});
```

### The notch, the clock and the home bar

On a phone, a game keeps its buttons and words clear of the notch, the clock and the home bar the way any web page does, and Zaisma does the rest:

- **In CSS**, ask for the whole screen (`<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`) and use `env(safe-area-inset-top)`, `-right`, `-bottom` and `-left`. Browsers leave those at zero in a frame, so on Zaisma they're filled in for you. In a shadow root, or a style your script changes later, use `var(--zaisma-safe-area-top, env(safe-area-inset-top, 0px))` and the like.
- **On a canvas**, `Zaisma.page.safeArea` is `{ topPx, rightPx, bottomPx, leftPx }`, how far each reaches in, in CSS pixels, and `Zaisma.page.on("safeArea", listener)` hears it change as the phone turns.
- **A game that doesn't ask for the whole screen** starts below the clock on a phone held upright, so nothing of it is ever under it.

Zaisma's own pieces (the touch controls of `@zaisma/input`, `@zaisma/game-menu`, `@zaisma/camera`, `@zaisma/tools`) already keep clear.

```js
const placePause = () => pauseButton.moveTo(16 + Zaisma.page.safeArea.leftPx, 16 + Zaisma.page.safeArea.topPx);
placePause();
Zaisma.page.on("safeArea", placePause);
```

### The game's calls on Zaisma's page

A game owns everything inside itself, in its own look: its menus, its rooms and codes, muting and kicking. What it can hand to the guide beside it:

- `Zaisma.page.openPlayerCard(playerId)`: Zaisma's player card for a player in the room the game is in, on that player's press in your game (a Card button on a scoreboard). It shows who they are, how the player knows them, Add friend, and Mute, Block and Report side by side. Only a player in the game's room, and only right after the player's own press, as `Zaisma.invite` does; anything else does nothing.
- `Zaisma.page.leave()`: ends play from your own menu, after your own confirm. The player lands on the game's page, where the guide's Leave lands.
- `Zaisma.page.openFeedback()`: Zaisma's feedback sheet, from your own menu (see Player feedback).

Each answers a promise; off Zaisma's page (your own site, a local test without a page) each fails with `not_on_zaisma`, and `openPlayerCard` with `bad_player_id` for something that isn't a player's id.

```js
cardButton.onclick = () => Zaisma.page.openPlayerCard(player.id);
quitConfirm.onclick = () => Zaisma.page.leave();
```

### The player's settings

A player's own settings follow them across every game that uses them: sound (overall, music, effects, voices), voice (open mic, push to talk or muted, and whether they hear others), camera (sensitivity, inverted look, shift lock), controls (the keys they moved, by action name, and the size of touch buttons), graphics (`automatic` to `high`), what shows on screen, and the languages they read and hear games in (`languageCode`, `voiceLanguageCode`: `automatic`, or a code like `lt`, `pt-BR` or `zh-Hans`). Zaisma keeps them, on the player's account or, for a guest, in that browser only; nothing in them says who the player is. The game menu piece, [`@zaisma/game-menu`](PIECES.md#zaismas-pieces), draws the screen for them; a game with a settings screen of its own uses the same record:

- `Zaisma.playerSettings.get()`: every setting, as made for any the player never changed.
- `Zaisma.playerSettings.set(changes)`: the settings the player just changed on your settings screen, only right after their own press in the game (`needs_player_tap` otherwise): a game never changes them in the player's name. `bad_player_settings` names a value it doesn't take.
- `Zaisma.playerSettings.on("change", listener)`: they changed in another game's menu, another tab or Zaisma's own Sound.

The overall volume and the voices' are the guide's own Sound, which Zaisma applies to the whole game and every voice already: a game applies music, effects and the rest itself. Off Zaisma's page each call fails with `not_on_zaisma`, and the game keeps them its own way.

```js
const settings = await Zaisma.playerSettings.get();
music.volume = settings.musicVolumePct / 100;
musicSlider.onchange = () => Zaisma.playerSettings.set({ musicVolumePct: Number(musicSlider.value) });
```

### Play that feels like an app

On Zaisma's page, a game plays like an app or a console game, not a web page: while it plays it gets every input, and the browser keeps only the player's ways out (Zaisma's guide key, closing the tab, the phone's own home gesture).

- **The guide's key:** holding Esc for half a second opens Zaisma's guide over your game, with a light running along the edge of the Z's glass in the corner as it's held; the first time a player plays, a hint says so once. A tap of Esc is still your game's (its pause menu): your game hears Esc go down and up as usual, and only the browser's repeats while it's held are kept from it. A player can pick Shift Tab or F1 instead in their settings; Zaisma catches that key before your game's own code, whatever the engine, so your game never hears it (Shift held alone still reaches it). A controller's menu button held does the same; on a phone the Z opens the guide. The guide's key is Zaisma's alone, the same in every game: no game can turn it off, so a game that uses a long hold of Esc loses that gesture.

- **Full screen on Play** on phones, tablets and Xbox, and on computers in Chrome, Brave and Edge, where the keyboard is held for the game too: Esc and the browser's shortcuts reach your game; holding Esc opens the guide, with Exit full screen one press away, and held on for about two seconds the browser leaves full screen itself. Safari and Firefox on computers would give Esc back to the browser, and the installed web app is a window of its own, so there the game fills the window and holding Esc opens the guide and nothing else. Full screen is at the guide's foot on every page, so a player can browse full screen and play without leaving it. An iPhone's browser has no full screen; the guide shows the way to the Home Screen. A phone is held to the game's `screen_orientation` where it allows.
- **The screen stays awake.**
- **Back asks first:** a swipe, a phone's Back, a mouse's or a controller's, and closing the tab ask "Leave the game?".
- **Nothing a website does with a press, a scroll or a gesture:** no pinch or double-tap zoom, no highlighted text or iOS editing gestures, no long-press or right-click menu, no page scrolling (the wheel, a trackpad, the arrows, Space, Page Up and Down, middle-click autoscroll, a Mac's two-finger swipe Back), no browser shortcuts (find, save, print, bookmark, zoom, help, Firefox's quick find), no mouse side buttons going Back, no pictures or links dragged out or files dropped in to open, and no keyboard focus hopping (Tab stays in the game, with no focus rings or text cursor over its words). Your game still hears every key and press first. As Play starts, the keyboard goes on to your game's biggest canvas (given `tabindex="-1"` if it has none, so it can take the focus), unless your game focused something itself, so an engine that listens on its canvas (Bevy, Godot, macroquad) gets its first keys with no click. Text fields keep all of theirs, a list or log your game scrolls itself still scrolls, your own draggable elements and drops work, and your own CSS and handlers always win (Zaisma's rules are the weakest on the page).
- **The controller drives the game,** on Edge on Xbox too, not the browser's pointer.

A room link starts the game without a press, so full screen and the Back check come with the player's first press in it.

`Zaisma.page.setGameView(changes)` turns any of it back, for the whole game or for one screen of it; only the names given change:

| Name | Default | What `true` means |
| --- | --- | --- |
| `fullScreenEnabled` | `true` | Play takes the whole screen where it can. `false` leaves full screen now. |
| `screenAwakeEnabled` | `true` | The screen stays awake while the game plays. |
| `leaveCheckEnabled` | `true` | Back and closing the tab ask "Leave the game?" first. |
| `zoomEnabled` | `false` | A pinch or a double tap zooms, as on a web page. |
| `textSelectionEnabled` | `false` | A press or a drag highlights text, and iOS's editing gestures work. |
| `browserMenuEnabled` | `false` | A right click or a long press opens the browser's own menu. |
| `pageScrollEnabled` | `false` | The wheel, a trackpad and the keys scroll the game's page, and the middle button autoscrolls. |
| `browserShortcutsEnabled` | `false` | The browser's shortcuts and a mouse's side buttons work, and full screen doesn't hold the keyboard. |
| `dragEnabled` | `false` | Pictures and links drag out, and a file dropped on the game opens in its place. |
| `keyboardFocusEnabled` | `false` | Tab moves between the game's buttons and fields, with focus rings. |
| `markMomentEnabled` | `true` | F8 marks a moment for the player's feedback (see Player feedback). `false` gives F8 to your game. |

It fails with `unknown_option` for a name it doesn't take and `bad_game_view` for a value that isn't `true` or `false`. Off Zaisma's page there's nothing to turn off: it resolves and does nothing. To let a phone turn, set `screen_orientation` to `either`.

```js
// A game with a code the player copies out of it.
await Zaisma.page.setGameView({ textSelectionEnabled: true });
```

### Zaisma's own sound

The player sets one volume and a mute for every game in the guide's Settings, and a volume of their own for voices (`room.voice`), kept on their account. Zaisma applies them to the game's audio itself, Web Audio and audio and video elements alike, on top of the game's own settings: a game needs to do nothing, and a game's own volume slider keeps working within Zaisma's.

Sound starts with the press on Play, in every browser: on Zaisma's page that press lands inside your game's own frame, and your game opens in that same page, so the browser counts it as a press in your game. In Safari, where sound starts only inside a press, your game's first `new AudioContext()` (with no `sampleRate` or `sinkId` asked) is handed one already started by it. A room link, or a game started from Play elsewhere, starts without a press: its sound starts on the player's first press in it.

## Achievements

What a player can achieve in a game, kept on their Zaisma profile with the game beside it and listed on the game's page. Awarding one shows Zaisma's own card over the game with its sound, whoever awards it, so the game draws nothing.

- **An achievement** is `{"id", "achievement_name", "title", "description", "image_id", "image_url", "is_secret", "page_awards_enabled", "earned_player_count", "earned_pct", "is_rare", "created_at", "updated_at"}`. A game has up to 200.
- **Its picture** is an image of kind `achievement_art`, square, 512 by 512 shows best (`POST /games/:slug/images?kind=achievement_art`): send its `id` as `image_id`. It shows on profiles and the game's list; `null` shows Zaisma's icon. A game keeps up to 400.
- **Rare** is counted, never set: `is_rare` is `true` while at most 10% of the accounts that played the game have it, once 20 have played (`earned_pct` is `null` until then). A rare one gets a longer card and its own sound.
- **Secret** (`is_secret`): players see only that there's one until they earn it.
- **An award** is `{"id", "achievement_id", "achievement_name", "player_id", "award_source", "award_status", "awarded_at", "taken_back_at"}`, with `award_source` `game_server`, `developer_api` or `game_page`, and `award_status` `active` until it's taken back. A player has one active award of an achievement at most: awarding it again answers the one there is with `is_already_earned` and shows nothing.
- **Who awards:** a game awards only its own, by name. Your game server on Zaisma calls `room.awardAchievement(playerId, achievementName)` (or `server.awardAchievement` outside a room); a game server on your own server does the same with an API key as `ZAISMA_KEY`; any server can call `award_achievement`.
- **From the game's page** (`Zaisma.achievements.award(achievementName)`) it works only for one you set `page_awards_enabled` `true` for, else `page_awards_off`. The page is the player's own browser, so anyone can call it by hand: right for a game with no server. `Zaisma.achievements.list()` answers them all with which ones the player has, for a list in the game.
- **Guests keep nothing:** a guest's player ID is `no_player` here, and `account_needed` from the game server and the SDK.
- **On a profile** achievements follow who may see what the player played; the player picks the ones that lead it.
- **Removing:** `remove_achievement` works once nobody has it (`achievement_has_players`). A deleted game's achievements and awards go with it, and a deleted account's awards go with the account.
- A key reads achievements and awards with `purchase_access` `read` and changes them with `write`.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/achievements` (`list_achievements`) | The game's `achievements`, in the order they were made. |
| `PUT /games/:slug/achievements/:achievement_name` (`set_achievement`) | Make or replace one, whole: `{"title", "description", "image_id", "is_secret", "page_awards_enabled"}`, every key every time. Answers the `achievement` (201 when it's new) and `next_steps`. Replacing keeps its `id` and everyone who has it. |
| `DELETE /games/:slug/achievements/:achievement_name` (`remove_achievement`) | Remove one nobody has, with its taken-back awards. Answers `removed_achievement_name` and `next_steps`. |
| `POST /games/:slug/achievement-awards` (`award_achievement`) | Award one: `{"player_id", "achievement_name"}`. Answers the `achievement_award`, the `achievement`, `is_already_earned` and `next_steps` (201 when the award is new). |
| `GET /games/:slug/achievement-awards` (`list_achievement_awards`) | Awards, newest first, 50 at a time (`next_cursor`); filter with `player_id`, `achievement_name` and `award_status`. |
| `POST /games/:slug/achievement-awards/:achievement_award_id/take-back` (`take_back_achievement`) | Take an award back: it leaves the player's profile. Answers the `achievement_award`. `award_already_taken_back` when it was. |

## Avatar items

What a player earns in a game and then wears on their avatar in every game on Zaisma, the game credited beside it ("from Frostbound", linking its page). Every player has the free starter wardrobe; an avatar item is one more thing they own. Nothing here costs anything and nothing is sold: a game grants its items for what players do.

- **An avatar item** is one of the starter wardrobe's parts in the game's own colours, with the game's own label: `{"id", "item_name", "label", "slot_name", "part_item_name", "main_color", "accent_color", "page_grants_enabled", "owner_count", "created_at", "updated_at"}`. `list_avatar_items` lists the parts one can be built from under `wardrobe_parts`, each with its `slot_name` and whether it takes a `main_color` and an `accent_color` (`"#rrggbb"`, or `null` for a colour the part doesn't take). Its `item_name` is unique within the game, its `id` (`avatar_item_…`) the same in every game; it stays in its part's slot once made. A game has up to 200. Your own art for an item isn't in this build.
- **Ownership** is grants, never a flag: a grant is `{"id", "avatar_item_id", "item_name", "player_id", "grant_source", "grant_status", "granted_at", "taken_back_at"}`, with `grant_source` `game_server`, `developer_api` or `game_page`, and `grant_status` `active` until it's taken back. A player owns an item through one active grant: granting it again records nothing and answers the grant that owns it with `is_already_owned: true`, also when two grants arrive at once. A grant taken back keeps its row; granting again makes a new one.
- **Who grants:** a game grants only its own items, by name: another game's item, or one of Zaisma's, is `no_avatar_item`. Your game server on Zaisma calls `room.grantAvatarItem(playerId, itemName)` (or `server.grantAvatarItem` outside a room); a game server on your own server does the same with an API key with `purchase_access` `write` as `zaismaKey` (`ZAISMA_KEY`), which calls `grant_avatar_item`; any server of yours can call `grant_avatar_item` itself.
- **Grants from the game's page** (`Zaisma.avatarItems.grant(itemName)`) work only for an item you set `page_grants_enabled` `true` for, else `page_grants_off`. The page is the player's own browser: anyone can call it by hand, so switch it on only for an item that's fine for anyone to have (one for finishing the tutorial, say), and grant anything earned from a server. The player's pass proves who they are and which game is asking.
- **Guests own nothing:** nothing of a guest is kept, so a guest's player ID is `no_player` here, and `account_needed` from the game server and the SDK. `Zaisma.avatarItems.showEarned({ label })` shows a guest what they earned with a Sign in button; grant again once they're signed in.
- **Wearing:** the player picks what to wear on their avatar page, among the starter wardrobe and what they own. A look as games read it (`GET /players/:player_id`, `Zaisma.player.getProfile`) has each worn item already in `avatar` as its part in its colours, so any game draws it without knowing it, and `worn_avatar_items` beside it says what each is and the game it came from. Others see a game's item worn once the game is out (live, listed or unlisted). An item taken back drops out of the look and the starter item under it shows; the rest of the look stays.
- **Removing:** `remove_avatar_item` works once nobody owns the item (`avatar_item_has_owners`): players keep what they earned. A deleted game's items and grants go with it. A deleted account's grants are taken back and keep only the opaque player ID.
- A key reads avatar items and grants with `purchase_access` `read` and changes them with `write`.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/avatar-items` (`list_avatar_items`) | The game's `avatar_items` by `item_name`, each with its `owner_count`, and the `wardrobe_parts` an item can be built from. |
| `PUT /games/:slug/avatar-items/:item_name` (`set_avatar_item`) | Make or replace one avatar item, whole: `{"label", "part_item_name", "main_color", "accent_color", "page_grants_enabled"}`, every key every time. Answers the `avatar_item` (201 when it's new) and `next_steps`. Replacing keeps its `id` and its owners. |
| `DELETE /games/:slug/avatar-items/:item_name` (`remove_avatar_item`) | Remove one nobody owns, with its taken-back grants. Answers `removed_item_name` and `next_steps`. |
| `POST /games/:slug/avatar-item-grants` (`grant_avatar_item`) | Give a player one: `{"player_id", "item_name"}`. Answers the `avatar_item_grant` that owns it, the `avatar_item`, `is_already_owned` and `next_steps` (201 when the grant is new). |
| `GET /games/:slug/avatar-item-grants` (`list_avatar_item_grants`) | Grants, newest first, 50 at a time (`next_cursor`); filter with `player_id`, `item_name` and `grant_status`. |
| `POST /games/:slug/avatar-item-grants/:avatar_item_grant_id/take-back` (`take_back_avatar_item`) | Take a grant back: the player no longer owns the item, and it drops out of what they wear. Answers the `avatar_item_grant`. `already_taken_back` when it was. |

## Selling with the buy sheet

Players buy a game's priced items through Zaisma's buy sheet. The developer connects their own Stripe account (Stripe Connect Standard): they are the seller, every sale is a direct charge on their account, the money goes to them, and Zaisma takes no fee. Stripe's own fees apply. The sheet and the receipt show the account's `business_name` and `support_email`. Until an account is connected and can take payments, the sheet answers `stripe_not_connected` or `stripe_cannot_take_payments`, and setting a price answers `next_steps` pointing at `get_stripe_account`.

**Connecting needs the developer.** It decides where players' money goes, so it needs their passkey on zaisma.com. Through a key or a connected app, `POST /stripe-account/connection-links` answers `confirmation_needed` (403) with `confirm_url`, Developer settings' Payments part, where they connect with their passkey. From the dashboard's own signed-in session, with the passkey tapped in the last 10 minutes, it answers a `connect_url`. These calls need `stripe_account_access` (see What a key can do). Disconnecting and Stripe Tax need no passkey, since they only stop sales or change tax.

| Call | What it does |
| --- | --- |
| `GET /stripe-account` | The connection: `{"stripe_account": {"is_connected", "stripe_account_id", "can_take_payments", "country_code", "default_currency_code", "business_name", "support_email", "is_stripe_tax_used", "connected_at", "balance"}}`. With nothing connected, `is_connected`, `can_take_payments` and `is_stripe_tax_used` are `false` and the rest `null`. `balance` is Stripe's own figures, read live and never a sum Zaisma works out: `{"currency_code", "available_minor_units", "pending_minor_units", "other_currency_balances": [{"currency_code", "available_minor_units", "pending_minor_units"}], "next_payout": {"amount_minor_units", "currency_code", "arrives_at"} | null}` (`next_payout` is `null` with manual payouts). It is `null` when nothing is connected, or when Stripe doesn't answer within 3 seconds, with the rest of the answer as usual. `can_take_payments` is whether Stripe lets the account take payments now; a new account may need details on Stripe first. Needs `stripe_account_access` `read`. |
| `POST /stripe-account/connection-links` | Ask for the link to connect or make a Stripe account on: answers `connect_url`, `expires_at` (10 minutes) and `next_steps` (`get_stripe_account` once they have), with 201. The link works only for this developer signed in on zaisma.com. A key or connected app answers `confirmation_needed`, as above. |
| `PATCH /stripe-account` | `{"is_stripe_tax_used"}`, true or false (`bad_is_stripe_tax_used`). Answers the `stripe_account` and `next_steps`. `stripe_not_connected` with no account. |
| `DELETE /stripe-account` | Disconnect: players can't buy priced items until an account is connected again. Answers the empty `stripe_account` (`is_connected` false) and `next_steps`. Sales so far stay, and refunding them goes through the Stripe dashboard. `stripe_not_connected` with no account. |

- **Where Stripe comes back to.** `GET /stripe/connect-return` is a page route, not part of the API: after Stripe, it goes back to the payments settings on zaisma.com with `?stripe=` `connected`, `cancelled`, `link_expired`, `signed_out` or `account_taken` (the Stripe account is already connected to another Zaisma account). A new connection starts with Stripe Tax off.
- **Stripe Tax.** `is_stripe_tax_used: true` has Stripe Tax work out the tax inside each price for the player's country and record it on the developer's Stripe account (Stripe Tax must be set up there). Prices never change with it: the price a game shows stays what the player pays.
- **Stripe's events.** Stripe tells Zaisma what happens on connected accounts at `POST /stripe/connect-events`, checked by Stripe's signature before anything is read. A payment that succeeded completes the purchase and one that failed fails it. A refund on Stripe's side (the dashboard or this API) records `refunded_minor_units`, and a refund of all of it takes the item back. A lost dispute takes the item back too (`purchase_status` `charged_back`); an open or won one changes nothing. `account.updated` refreshes the connection, and Zaisma being disconnected on Stripe's side forgets it, as `DELETE /stripe-account` does. Each is handled once, however often Stripe sends it.

**In the game**, `Zaisma.items.buy(itemName, { itemCount, gameAccountId, ownedCount })`: on the game's zaisma.com page the sheet opens centered over the game, which keeps running; on the developer's own site a zaisma.com window opens. `itemCount` is how many of a consumable (1 unless said; always 1 for a permanent item), `gameAccountId` is the game's own ID for the player, kept on the purchase and its receipt, and `ownedCount` is how many the player already has in the game, which the sheet shows ("You have 3"); only the game knows it, since Zaisma doesn't count a consumable's uses. Open it from the game's shop or a menu the player chose to open, never in the middle of a fight. It resolves with `{ status, purchase }`, `purchase` in the SDK's camelCase `Purchase` (`id`, `itemName`, `itemCount`, `purchaseStatus`, `paidMinorUnits`, `receipt` and the rest, as the `purchase` event hands it over), or `null`:

- `bought`: the player paid. `purchase` has its `receipt` (pass it to your game server to check, see Receipts above). The player's next pass lists the item at once, so `Zaisma.items.owns` says so right away.
- `cancelled`: nothing was charged. The player closed the sheet or the window before paying, or already owned the item (a permanent one), so there was nothing to buy. `purchase` is `null`. `Zaisma.items.owns` tells the two apart.
- `failed`: the payment didn't go through, or it was still settling when the sheet closed (a bank's confirmation, Apple Pay, Google Pay). `purchase` is the purchase when there is one (`purchaseStatus` `pending` or `failed`, `receipt` empty), else `null`. A payment still settling can complete later: then the item arrives as any purchase does, and the `purchase` event fires, so don't treat a `pending` one as final.

Every player outcome resolves; only the developer's mistakes reject, with an error whose `code` is `needs_player_tap`, `bad_item_name` (itemName isn't an item name), `no_item` (the game has no item by that name), `no_game` (the game isn't open to play here), `not_for_sale`, `stripe_not_connected`, `stripe_cannot_take_payments`, `bad_item_count`, `bad_game_account_id`, `bad_owned_count`, `unknown_option`, `not_on_zaisma` or `request_failed`.

- **The tap rule.** The sheet opens only right after the player taps or presses a key in the game, so call `buy` from that handler. Otherwise it fails with `needs_player_tap`, and nothing opens by itself.
- **On your own site.** The window is `zaisma.com/buy/<slug>/<item_name>`. It answers your page only if the page's address is one Zaisma knows is yours: the host of one of the game's `own_server_urls` on https (a `wss://` address counts as https), or a redirect address of one of your sign-in apps. Any other opener hears nothing, so `buy` waits until the player closes the window and then resolves `cancelled`, even if the purchase went through. The purchase still completes either way, and the game sees it in its next pass and in the `purchase` event.
- **The EU line.** Players in the EU, the EEA and the UK see "You get it now, so you can't cancel it in the next 14 days." above Buy, because digital content delivered at once loses the 14-day withdrawal right only if the buyer is told before they buy. The receipt email repeats it.
- **Buy waits a moment.** Buy can't be pressed for a fraction of a second after the sheet draws it, so a tap meant for the game can't land on it.
- **Events.** `Zaisma.items.on("sheetOpen", listener)` runs when the sheet opens and `"sheetClose"` when it closes, bought or not, each with `{ itemName }`; `off` stops listening. A game can pause on `sheetOpen`, since it keeps running behind the sheet. A bought item reaches the game as Getting purchases to your game says: `Zaisma.items.on("purchase")`, the game server's `onPurchase`, or your own server.
- **Local prices.** The sheet shows the price the player's country pays, by `local_prices` (see Prices under Items and purchases).
- **Refunds.** `refund_purchase` (`POST /games/:slug/purchases/:purchase_id/refund`) refunds a sale through the developer's Stripe account. By default it refunds all of what's left; with `amount_minor_units`, in the sale's `currency_code` (499 is 4.99), only that much goes back. A full refund takes the item back (`purchase_status` `refunded`), so the player no longer owns it from their next pass. A partial refund leaves it with the player and adds to `refunded_minor_units`. `bad_amount_minor_units` when the amount isn't a whole number from 1 to what's left; `purchase_not_paid` for a sale that is pending or failed; `already_refunded` for one refunded or charged back; a grant takes no amount. After the Stripe account is disconnected (or replaced), `stripe_not_connected`: refund the sale in the Stripe dashboard, and the item goes back once Stripe tells Zaisma, if an account is connected then.

**Guests buy.** A guest buys in the same sheet, with nothing for your game to change: Apple Pay or Google Pay in two taps, or a card typed into Stripe's form for that one buy (nothing is saved, on Zaisma's side or yours). They buy in any game a guest can play: a game whose `account_requirement` isn't `none`, or whose `minimum_player_age_years` is over 13, asks a guest to make an account first, and so does a game itself (`full_game_item_name`).

- **One player ID from the first buy.** A guest who buys keeps that player ID in that browser, on every pass after it: a reload, a closed browser, a new day. `kind` stays `guest`. `Zaisma.items.owns`, `player.ownedItemNames`, receipts, the `purchase` event, `onPurchase`, your own server and webhooks see the purchase as any player's, on the relay, in Zaisma rooms and on your own server. Its `player_id` is that ID in `list_purchases`, `get_player_items`, refunds, Stripe's refunds and disputes, and `grant_item`. A game server you run yourself hands a guest's purchases to `onPurchase` from the `@zaisma/game-server` release whose changelog says so; on an older one they wait, unhandled, until you update it.
- **Into an account.** After a guest's first purchase the sheet offers a free account once, and never again. Making one, or signing in, in that browser moves every guest purchase into the account: from then on they're the account's player ID's, in every pass, list and receipt Zaisma signs after the move (a receipt signed before it still names the guest's ID). A permanent item the account owns already stays with the guest's ID. Purchases already handled stay handled.
- **A lost browser.** The receipt goes to the email the guest paid with (Zaisma keeps no guest's email; the payment's details stay on your Stripe account). Its link moves that purchase, and the guest's earlier ones, to whichever browser opens it, or into the account signed in there. A guest's purchases are in one browser at a time, so a link someone hands a guest never takes what that guest bought; the move gives them the player ID of the browser they move to, as the move into an account does. To play them in another browser or the Home Screen app, the guest makes an account.
- **Limits.** A guest spends up to about USD 100 in 7 days on Zaisma, as a new account does in its first days; past it the sheet says so, and `buy` resolves `cancelled`.

## Kept rooms

Rooms a game server keeps with `room.setKept(true)`, for worlds that last, like a survival server: when everyone leaves, a kept room sleeps with its world saved instead of ending, costs nothing while it sleeps, and wakes as it was when someone joins. A listed one stays on the game page's Rooms tab with nobody in it. See "Lobbies and matches" in the README.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/kept-rooms` | The game's `kept_rooms`, most recently played first, each `{"room_code", "name", "saved_size_bytes", "saved_at", "last_played_at", "created_at", "erases_at"}` (`erases_at`: when a deleted world is erased, null for any other); `waiting_kept_rooms_size_bytes` (worlds waiting to be erased, on the hosting meter but outside the game's storage); and `kept_rooms_size_bytes`, `storage_size_bytes` (the database and kept rooms together) and `maximum_storage_size_bytes` (10 GB, the most a game can keep). |
| `DELETE /games/:slug/kept-rooms/:room_code` | Delete one's world: players in it are sent out ("This world was deleted."), and it waits a week before it's erased. Answers `is_deleted`, `erases_at` and `next_steps`; a repeat answers the same `erases_at`. In a game nobody but its developer ever played it goes at once, with `erases_at` null. An unknown code is `no_kept_room`. Not for ending a match: the game server does that with `room.end()`. |
| `POST /games/:slug/kept-rooms/:room_code/bring-back` | Brings a deleted world back, with the same code. Until its `erases_at` it's as it was; after that it comes back from its last copy, for about 28 days after it was deleted, on its way for a minute or more. Answers `is_brought_back`, `is_bringing_back` (`true` while it's coming back from a copy), `copy_saved_at` (when that copy was made; anything played after it is lost) and `next_steps`. `kept_room_not_waiting` (409) for a world that isn't deleted; `kept_room_erasing` (409) mid-erase; `no_kept_room` (404) past its 28 days; `game_removed` (403), `game_storage_full` (403), `room_code_in_use` (409), `no_kept_room_copy` (404) and `slow_down` (429, past 100 GB of worlds brought back in a day) for one coming back from a copy. |
| `GET /games/:slug/kept-rooms/:room_code/restores` | How far a world can go back: `earliest_restore_to_at` (when it was kept, or 30 days ago) and its `restores` that can still be undone, newest first. What a game's own restore screen draws from. |
| `POST /games/:slug/kept-rooms/:room_code/restores` | Puts one world back as it was at any minute in the last 30 days: `{"restore_to_at": "2026-10-18T14:04:00Z"}`. Answers `kept_room_restore` (`{"id", "room_code", "restore_to_at", "restored_at", "undoes_kept_room_restore_id", "kept_room_restore_batch_id", "undo_expires_at"}`), `live_version_published_since` and `next_steps`. `bad_time` (400) outside the last 30 days or before it was kept; `no_kept_room` (404) for a deleted world, so bring it back first; `slow_down` (429) past 5 a minute per world; `kept_room_restore_unavailable` (501) where rooms keep no history. |
| `POST /games/:slug/kept-rooms/:room_code/restores/:kept_room_restore_id/undo` | Back to just before that restore, for 30 days after it, with the same answer. An undo is a restore too, so it can be undone the same way. `no_kept_room_restore` (404). |
| `POST /games/:slug/kept-room-restores` | Puts every kept room of the game back to one moment: `{"restore_to_at"}`. Answers `202` at once with `kept_room_restore_batch` (`{"id", "restore_to_at", "started_at", "finished_at", "undoes_kept_room_restore_batch_id", "undo_expires_at", "kept_room_count", "restored_room_count", "skipped_room_count", "failed_room_count", "failed_room_codes"}`), `live_version_published_since` and `next_steps`, which name `restore_database` with the same time. Worlds waiting to be erased and worlds kept after the moment stay as they are. `kept_room_restore_batch_running` (409) while one runs. |
| `GET /games/:slug/kept-room-restores/:kept_room_restore_batch_id` | How it's going: `kept_room_restore_batch`. `no_kept_room_restore_batch` (404). |
| `POST /games/:slug/kept-room-restores/:kept_room_restore_batch_id/undo` | Each world it restored back to just before it, for 30 days after it, with the same answer as starting one. |
| `POST /games/:slug/kept-rooms/:room_code/erase-now` | Erases a waiting world without waiting. It always answers `confirmation_needed` first, for the developer's passkey tap: a key or an AI alone never skips the week. Then `is_erased` and `next_steps`; its last copy can still bring it back for about 28 days after it was deleted. `kept_room_not_waiting` (409) for a world that isn't waiting; `kept_room_erasing` (409) once its week is over. |

- **Storage:** saved worlds count toward the game's storage with its database, on the game's hosting meter (see Hosting and credit), up to 10 GB. A kept room writes its size as it empties and at most hourly while players are in it, so the total is close, not exact. At 10 GB, `room.setKept(true)` leaves the room unkept and the game server's log says why, and the database can't grow (`database_full`), but rooms already kept keep saving: no world is lost to the limit.
- **Waking:** a world waking runs `onRestored` with `restoreInfo.lostDurationSec` 0, since it saved as the last player left, and `restoreInfo.savedAt`, for the time that passed. It wakes on the game's live version; `restoreInfo.savedVersionId` says which version saved it, so you can bring an older world up to date.
- **A deleted world waits a week:** deleting a world, or ending one with `POST /games/:slug/rooms/:room_code/end`, sends its players out and keeps it as it was until `erases_at`. Until then nobody can join it ("This world was deleted."), no room message or new version reaches it, and its code stays taken, so a game with one shared world by a fixed code can't open a new one under it until the world is erased. It stays on the hosting meter but outside the game's storage and its 10 GB, so deleting makes room at once. `bring_back_kept_room` brings it back; only the developer's passkey tap erases it sooner. A key or an AI app deleting worlds is a security alert, at most one a day per game. `room.end()` in the game server stays final: how a world ends is the game's own rule.
- **Going back to a moment:** a restore reaches any minute in the last 30 days, as the world was last saved by then, and costs nothing of its own: normal use counts on the hosting meter, a world's size counts on storage, and the month's use isn't rolled back. Players in the world drop for a second or two and reconnect. Its game server's `onRestored` runs with `restoreInfo.keptRoomRestore` (`{ id, restoreToAt, restoredAt, undoesKeptRoomRestoreId, erasedPlayerIds }`), and the game tells players its own way; Zaisma says nothing to them. A restore never undoes a takedown and never changes what a player owns through Zaisma: purchases stay as they are, so a game that keeps a grant only in the world's state reads the player's `ownedItemNames` again. The world's state came back with any player erased since the moment still in it, so drop `erasedPlayerIds` from it in `onRestored`.
- **A bad update:** worlds, database and version are separate calls. `live_version_published_since` says when the live version went live after the moment, since it could do the damage again, and `next_steps` names `publish_version` for the version live at that moment; a restore of every world names `restore_database` with the same time too.
- **A game's own restore screen:** a game server calls `server.listKeptRoomRestores(roomCode)`, `server.restoreKeptRoom(roomCode, { restoreToAt })` and `server.undoKeptRoomRestore(roomCode, keptRoomRestoreId)` for any of its kept rooms, by its own rule of who may. Called from inside that room, the room starts over, so nothing after the call runs on it.
- **A deleted world comes back:** for about 28 days after it's deleted, from a copy made at Backblaze as its deletion starts or from the last night's, so up to a day can be lost, and a world played after that copy loses what came after. It can't undo a takedown, and doesn't come back past the game's 10 GB. A game server's own `room.end()`, `room.setKept(false)` and deleting the game stay final. `list_kept_rooms`' `deleted_kept_rooms` says which can come back and until when, and how it's going (`bring_back_started_at`, `bring_back_failed_at`).
- **When the game is unavailable** (taken down, made private): players in a kept room are sent out and it sleeps, kept. Deleting the game deletes its kept rooms.
- **One shared world:** `room.roomCode` tells the game server which room it's in, so it can keep only its world's room and refuse players elsewhere in `canJoin`.
- **On your own server** the Node runner keeps kept rooms' states in its `--room-state-file` until they end, and a kept room that ends is gone: the week's wait and copies of deleted worlds are Zaisma's. `server.restoreKeptRoom` works there too, from copies in the same file: one a minute for a day and one an hour back to 30 days, when a state changed, so past a day it goes to the newest copy at or before the time. `erasedPlayerIds` is empty there, since that server keeps no list of them.
- A key lists with `game_access` `read` and deletes with `write`.

## Reaching live rooms

A game reaches its own live rooms from anywhere it runs: its game server in a room (`room.sendToRoom`, `room.sendToEveryRoom`, `room.listRooms`) or in its requests, schedules and webhooks (`server.` the same, plus `getRoom`, `kickFromRoom` and `endRoom`), its developer's scripts through these calls, and their AI through the MCP. A survival game with 400 worlds starts its blood moon in all of them at 8pm; one world tells another that a party is on its way; the game's own moderation page tells world 213 to freeze a griefer. Zaisma draws nothing: there's no screen for it, so a game builds its own tools on the calls.

A room message goes to the room's game server, `onRoomMessage(state, roomMessage, room)`, which decides what players see. A room whose game server has no `onRoomMessage` hands it to every player's and spectator's game as the room's `roomMessage` event, so a game with no server code still gets announcements. `roomMessage` is `{ message, senderKind, fromRoomCode, sentAt }`: the message as sent (plain JSON, up to 16 KB), who sent it (`room`, another room's game server; `server`, the game server outside rooms; `developer`, these calls and the MCP, scheduled sends included), the sending room's code (null unless `senderKind` is `room`) and when.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/rooms` | The game's live rooms on Zaisma, newest first: rooms that are running, and kept rooms asleep with nobody in them. Each `{"room_code", "name", "labels", "player_count", "maximum_player_count", "spectator_count", "is_listed", "is_open", "is_kept", "version_id", "continent", "created_at"}`; `room_count`; up to 500, with `next_cursor` for the rest (pass it as `cursor`). A room's `labels` are a list of `{"label_name", "label_value"}`; `?labels=[{"label_name":"Map","label_value":"Docks"}]` (as JSON) gives only rooms holding every label given. |
| `GET /games/:slug/rooms/:room_code` | One live room as `room`, and who's in it as `players`: its players in join order, then its spectators, each `{"player_id", "name", "kind", "is_away", "away_reason", "joined_at", "is_spectator"}`. A kept room asleep has nobody. An unknown code is `no_room`. |
| `POST /games/:slug/rooms/:room_code/messages` | A room message to one room, `{ "message" }`: answers `is_delivered`. A kept room with nobody in it wakes for it. `no_room` when it isn't running, `room_busy` when it took 100 room messages in the last second. |
| `POST /games/:slug/room-messages` | A room message to every live room with someone in it, `{ "message", "labels", "send_at" }`: `labels` (optional) only rooms holding every one of them. Kept rooms asleep with nobody in them don't wake for it. Now, it answers `room_count`, how many rooms took it. With `send_at`, an ISO time from 10 seconds to 90 days ahead, it waits and answers `scheduled_room_message` (`{"id", "send_at", "labels", "created_at"}`, a `scheduled_room_message_…` ID), going out within a minute after its time; the other field is null. |
| `GET /games/:slug/room-messages` | The scheduled ones waiting, soonest first, then the last 20 that went out, each `{"id", "message", "labels", "send_at", "created_at", "sent_at", "delivered_room_count"}`. |
| `DELETE /games/:slug/room-messages/:scheduled_room_message_id` | Cancel one waiting: `is_cancelled`. One that went out is `no_scheduled_room_message`. |
| `POST /games/:slug/rooms/:room_code/kick` | Remove a player or spectator, `{ "player_id", "message", "is_kept_out" }`, as the room's own `room.kick` would: they're told `message` (up to 200 characters, your game's words within the content rules) and sent out, `onLeave` hears reason `kicked`, and `is_kept_out` keeps them out for the rest of the match. Answers `is_kicked`; `no_player_in_room` when they aren't in it. |
| `POST /games/:slug/rooms/:room_code/end` | End a room's match, `{ "message", "confirm": true }`: everyone in it hears `message` (up to 200 characters) and is sent out. A kept room's world waits a week to be erased (see Kept rooms), and `erases_at` says when; it's null for any other room, and in a game nobody but its developer ever played. Without `"confirm": true` it's `needs_confirm`, so an AI asks you first. Answers `is_ended` and `erases_at`. |

- **Limits:** a room's game server sends up to 20 room messages a second (`room_call_limit` past it), and a room takes up to 100 a second (`room_busy`, and `isDelivered` false for a game server). Sends to every room are up to 10 a minute for the whole game, from its game server, these calls and the MCP together (`every_room_send_limit` here, `room_call_limit` in the game server), and up to 100 scheduled ones wait at once (`too_many_scheduled_room_messages`). `ROOM_MESSAGE_LIMITS` in the game server package has them all.
- **What it costs:** each room a message reaches is one request to that room on the game's hosting meter, with the time it keeps the room awake and its game server's CPU, as its players' messages are. A send to every room costs as many requests as rooms it reaches.
- **A scheduled send** goes out with the game's live version's rooms at the time. A game that can't be played then (nothing live, held, taken down, or its hosting paused) has it recorded as sent with `delivered_room_count` 0.
- **On your own server** the Node runner gives its game server the same calls among its own rooms, in the same process: `room.listRooms` lists the runner's rooms, a send to a kept room asleep in its `--room-state-file` wakes it, and every-room sends share the same 10 a minute. These calls and the MCP reach only rooms on Zaisma: rooms on your own servers are your game server's to reach. The local bench sends as these calls do with `POST /bench/api/room-messages` (see the README's "The bench's API, for your AI").
- A key lists and looks with `game_access` `read`, and sends, kicks and ends with `write`.

A live event that starts everywhere at 8pm, sent with `send_at`:

```js
// zaisma-server.js
export default {
  setup: () => ({ isBloodMoon: false }),
  onRoomMessage(state, roomMessage, room) {
    if (roomMessage.message.kind !== "blood_moon") return;
    room.broadcast({ kind: "blood_moon", durationSec: roomMessage.message.duration_sec });
    return { ...state, isBloodMoon: true };
  },
};
```

```bash
curl -X POST https://zaisma.com/api/dev/games/frostbound/room-messages \
  -H "Authorization: Bearer $ZAISMA_KEY" -H "Content-Type: application/json" \
  -d '{"message": {"kind": "blood_moon", "duration_sec": 600}, "send_at": "2026-11-06T20:00:00Z"}'
```

## A game server's logs

Everything a game's own game server prints on Zaisma, kept 30 days and free: every `console.log`, `info`, `warn`, `error` and `debug` (`trace` counts as debug; `dir` and `table` as log), in rooms and in `onRequest`, `onSchedule` and `onWebhook`, plus each crash or stop written down in full as an `error` line starting `Zaisma:` (or with the error's stack). A handler that kept a real-time room waiting (for a database, a fetch) is named in a `warn` line with how long the match stood still and what to do: move the wait into `room.startTask` (at once the first time, then once a minute). Read them with `get_logs` or `zaisma logs <slug> --follow`.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/logs` | The newest lines in `log_lines`, oldest first, each `{"logged_at", "level", "text", "source_kind", "room_code", "version_id", "copy_restart"}`, with `next_cursor` and `new_lines_cursor`. Narrow it with `room_code`, `minimum_level` (`debug`, the default, `info` for all but debug, `warn` or `error`), `source_kind` (`room`, `request`, `schedule` or `webhook`) and `search_text` (contained, ignoring case); `maximum_line_count` is 1 to 500, 100 by default. |

- **Going back and following:** `cursor` (a `next_cursor`) answers the lines before an earlier answer's, `null` when there are none. `new_lines_cursor` answers only the lines written since the answer that gave it, so to follow, call once and then keep passing back the `new_lines_cursor` each answer gives; following goes by when lines were written, so a room writing late never makes you miss a line. Give one or the other (`two_log_cursors`).
- **How soon:** lines reach the logs within 30 seconds, and within 2 seconds for the next 10 minutes once someone has read them, so the first call while testing can come up empty and the next ones keep up.
- **Text:** strings as they are, everything else as JSON, an `Error` with its stack, joined by spaces as a console shows them; up to 4,000 characters a line. A call that prints more than 1,000 lines keeps the first 1,000 and adds one line saying how many it dropped, and each room (and the game server outside rooms) keeps up to 20 MB a day, then says so in one line and keeps nothing more until midnight UTC.
- **The game server's copy started again:** when a real-time room loses its copy of the game server, Zaisma adds one line naming one cause, what was lost, how long the room paused and what to do, within about 10 seconds (`logged_at` is when it happened), and once a minute at most. Its `copy_restart` is the same as data, `null` on every other line: `cause`, `is_state_kept` (the room carried on from its state as it was; `false` when from its last copy, up to 5 seconds old), `pause_duration_ms` (the longest its ticks were held up at once, as the new copy loaded or as the room went on there: the pause players could see; `null` when it couldn't be measured), `call_cpu_duration_ms` (`null`, but on lines from before December 24, 2026) and `fix` (`null` when there's nothing to do; for a pause of 200 ms or more, players feel it, so it says to build what every room shares in `prepareCopy`, in pieces the match goes on between). `cause` is `out_of_memory`, `other_room_stopped` (another room's call ran on too long), `unused` (no call for 2 minutes), `unanswered` (nothing the game did: Cloudflare's copy stopped answering, so the room left it), `cloudflare` (nothing the game did: Cloudflare moves nearly every room that does real work to a fresh copy once, usually in its first half minute, and any room now and then) or `unknown` (the measurements never came, or a room has had 3 unexplained moves within 30 minutes: then `fix` says to measure memory, which Zaisma can't see). Lines from before December 24, 2026 can also say `long_call` or `other_room_long_call` (a call of over about 1 second of CPU).
- **Who can read them:** a key with `stats_access` `read`. Anything the game server prints is in its logs, so don't print players' details or secrets you wouldn't want there; they're deleted after 30 days, and with the game.
- **Mistakes in a game server's code** are lines here too, each with a code: a room call with wrong arguments (`bad_room_call`, the call as its field, like `room.kick`), too many reserves a minute or room calls in one go (`room_call_limit`), a call that can't run here, like `room.reserve` where the host makes no rooms, or any change from `canJoin` or `stateView` (`room_call_unavailable`), and a handler that answers something that isn't a state, or a `canJoin` that answers nothing (`bad_handler_answer`). The state stays as it was and the player is turned away, never let in by accident. The Node runner prints the same errors to its terminal.
- **Not here:** players' browser errors (they're in the browser's own console) and a game on your own server, which prints to its own terminal. `get_stats` still counts errors per day and lists the latest distinct ones.

## The game database

Every game has its own SQLite database, part of its hosting: the one its game servers use as `room.database` (see "The game database" in the README), empty until something writes to it. You and your AI reach the same database here, live, with the same checks and limits as game servers: look at its tables, query it, fix data and change its tables, and take the whole database out or bring one in. Whole numbers past 2^53 (9,007,199,254,740,991) are refused going in (`bad_values`) and can't be read back as numbers (`integer_too_large`), since JavaScript can't hold them exactly: store them as text, and read one with `CAST(column AS TEXT)`. A REAL as big as 1e20 reads fine. The database refuses what Cloudflare's SQLite refuses, on your own server too, so a query runs the same in both: PRAGMAs other than `table_info`, `table_xinfo`, `table_list`, `index_list`, `index_info`, `index_xinfo`, `foreign_key_list`, `foreign_key_check`, `defer_foreign_keys`, `quick_check`, `integrity_check` and `optimize` (keep a schema version in a table of your own, not `user_version`), `CREATE TEMP` tables and other temporary objects, and `sqlite_version()`, `sqlite_source_id()` and `load_extension()`; a statement is held to 100,000 bytes of UTF-8.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/database` | `tables` (`{"name", "sql"}`, the `sql` being its `CREATE TABLE`), `indexes` (`{"name", "table_name", "sql"}`, only ones made with `CREATE INDEX`), and `database_use_this_month`: `read_row_count`, `written_row_count`, `storage_size_bytes` and `maximum_storage_size_bytes` (10 GB, the most a game can keep), and `hosting_use_this_month`, the game's hosting meter as the stats answer it (see Hosting and credit), which the rows and storage count on. Also `restores`: the last 30 days' restores and undos, newest first, up to 50, as the restore calls below answer them. No row counts, because counting reads every row: query `SELECT count(*)` when you need one. |
| `POST /games/:slug/database/query` | Run one statement: `{"sql", "values"}`. Answers `rows` (a `SELECT`'s, or a change's with `RETURNING`; `[]` for none), `read_row_count` and `written_row_count` (what it counts on the game's hosting meter), and `next_steps`. |
| `POST /games/:slug/database/batch` | Run up to 100 statements in one transaction, `{"statements": [{"sql", "values"}]}`: all of them happen, or, if one fails, none do. Answers `statement_results`, one `{"rows", "read_row_count", "written_row_count"}` per statement, in order. |
| `GET /games/:slug/database/export?cursor=` | One part of the whole database as SQLite's own SQL dump, up to 4 MB: `dump_sql`, `next_cursor` (pass it as `cursor` for the next part; `null` on the last) and `read_row_count`. Leave `cursor` out to start. |
| `POST /games/:slug/database/import` | Add one part of a SQL dump, up to 5 MB, in one transaction: `{"dump_sql"}`. Answers `statement_count`, `skipped_statement_count` (the transaction and settings around the dump, below), `read_row_count`, `written_row_count` and `next_steps`. |
| `POST /games/:slug/database/erase-player` | Erase one player: `{"player_id"}`. Answers `erased_tables` (`{"table_name", "erased_row_count"}` for every table with a `player_id` column, 0 included), `written_row_count` and `next_steps`. |
| `POST /games/:slug/database/restores` | Put the database back as it was at a moment in the last 30 days: `{"restore_to_at": "2026-10-18T14:05:00Z"}`. Answers `database_restore` (`{"id", "restore_to_at", "restored_at", "undoes_database_restore_id", "undo_expires_at"}`), `erased_again_player_count` and `next_steps`. |
| `POST /games/:slug/database/restores/:database_restore_id/undo` | Undo a restore: back to just before it. Answers the same, with `undoes_database_restore_id` the restore it undid. |

- **values** fill the `?`s in order: text, numbers, `null`, or `{"blob_base64": "…"}` for bytes. Blobs come back the same way. SQLite has no true or false (send 1 or 0), and an object goes in as JSON text, read back with SQLite's JSON functions. Put values in `values`, never into the SQL.
- **One statement per query**, a trailing `;` is fine. `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`, `ATTACH` and `DETACH` are refused: a batch is the transaction.
- **Limits, the same as a game server's:** 100,000 characters of SQL, 100 values of up to 1 MB each, 100 statements a batch and 10,000 rows a statement (`too_many_rows`; page with `LIMIT`). An answer here also stops at 8 MB (`answer_too_big`), and a request at 6 MB. A statement that fails undoes itself, and a batch with it.
- **It's live.** Changes reach the game's rooms straight away, so the MCP's tools ask you before changing or deleting data a live game uses.
- **Export and import** use SQLite's own SQL dump, the `CREATE TABLE`s and `INSERT`s `sqlite3 game.sqlite .dump` writes, so the database moves between Zaisma and any SQLite, like the Node runner's `zaisma-database.sqlite`. The parts of an export, put together in order, are one dump: the first starts with `PRAGMA foreign_keys=OFF;` and `BEGIN TRANSACTION;`, each table comes with its rows, then AUTOINCREMENT's counters, the views, indexes and triggers (after the rows, so triggers don't fire on them) and `COMMIT;`. Export reads table by table, so writes the game makes meanwhile can land between parts: it isn't a snapshot. Its reads count, but it works past the free reads: your data is always yours to take.
- **Import only adds.** It runs a dump's `CREATE` and `INSERT` statements and leaves out what sqlite3 writes around them (`BEGIN`, `COMMIT`, `PRAGMA foreign_keys` and `writable_schema`, `ANALYZE` and its `sqlite_stat1` rows); anything else is refused (`bad_sql`), and so is `INSERT OR REPLACE`. A part makes its tables first and checks foreign keys when it ends, so a row can refer to a row after it or to a table made after it; a reference to a row in another part is refused (`bad_sql`) saying the parts must go in together. sqlite3's own `.dump` of a database with an fts5 search table imports too: its `INSERT INTO sqlite_schema` becomes the `CREATE VIRTUAL TABLE`, its shadow tables (`_data`, `_idx`, `_content`, `_docsize`, `_config`) are left out, and the table is filled again from its `_content` rows under their rowids (other virtual tables: import the `.sqlite` file). Export writes a search table's rows with their rowids, and reads a table with a primary key in key order, so a game writing during an export can't make it skip or repeat a row. A table that's already there stops it: to replace one, drop it first with a query. AUTOINCREMENT's counters only go up. Text and blobs in an `INSERT` are sent to the database as values, up to 2 MB each (a game server's own values are held to 1 MB), so a row bigger than a statement's 100,000 characters, or one grown past 1 MB by SQL, still goes in, and `unistr('…')`, which newer sqlite3 writes for text with line breaks, becomes its text. Each part is all or nothing and names the statement that stopped it; the parts before it stay in. Writes count like any write and stop at the free writes. The upload command cuts a dump into parts for you, and reads and writes `.sqlite` files.
- **Erasing a player** deletes every row whose column named `player_id` holds their ID, in every table that has one, in one transaction; other columns, like `winner_player_id`, are left alone. It works on any player ID (a player who asks you by email, say), counts towards the month's use but works past the free limits, and reaches the game's rooms at once. A foreign key without `ON DELETE CASCADE` that refuses the delete undoes the whole erase (`bad_sql`, naming the table). Zaisma does it for you when a player deletes their account, unless the game's `deleted_account_erase_enabled` is `false`. A game server does the same with `server.database.erasePlayer(playerId)`, on Zaisma and on your own server.
- **Restoring to a time** puts the whole database back as it was at that moment, tables and rows both, live: the undo for a bad import, a game server bug or a wrong `DELETE`. Cloudflare keeps 30 days of each database's history, so `restore_to_at` is an ISO time from the last 30 days, and not before the game was made (`bad_time`); `get_history` shows when the change you want to undo happened. Everything written since is gone until you undo the restore, which works for 30 days after it; an undo is a restore too, so it can be undone the same way. The database restarts to restore, so a game server's query in that second can answer `database_unavailable` (try again). Players erased since that moment (when they deleted their account, by `erase-player` or by a game server) are erased again, so a restore never brings them back, and the month's use isn't rolled back. Up to 5 restores and undos a minute per game (`slow_down`). On your own server the database is a file: copy it to keep earlier versions.
- **Use** counts on the game's one hosting meter (see Hosting and credit): rows written and read, counted the way Cloudflare bills them (an index changed counts as a row written, and a `SELECT` without an index reads every row it looks at), and the storage kept each day. Calls here count like the game's own. When the game's hosting pauses, reads and writes keep working for the hour running matches get, so a match's last save lands; then they answer `hosting_paused`. Exports, `GET /games/:slug/database` and erasing a player keep working whatever: the data is always yours. A game keeps up to 10 GB; at it, rows can change and go but not grow (`database_full`).

## Cloud saves

A signed-in player's progress in a game with cloud saves on is mirrored to their account from the game's own browser saves, with no code (see "Cloud saves" in the README). You and your AI reach every player's save here, by player ID: list them, read them, fix them, reset them, and go back to earlier versions. Saves stay apart from the game database, and each stays tied to its player: deleted with their account, never shown to other games. A save is the game's localStorage, and its IndexedDB databases when it keeps any (Unity, Godot and localForage do). Copying it never slows the game: only what the game changed is read again, in a worker off the thread that draws the game, and a save past 5 MB stays on the device and is read no further. Keep downloaded files in a database with "cache" in its name (like Unity's UnityCache), which saves skip, so they never count toward the save.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/saves` | The players with a save, 100 a page in player ID order: `saves`, each `{"player_id", "sha256", "size_bytes", "saved_at", "changed_by_kind", "save_copy_count", "version_id"}`, and `next_cursor` (pass it as `?cursor=` as it came; `null` on the last page). |
| `GET /games/:slug/saves/:player_id` | One save: `{"save": {…the same, "local_storage_items", "missing_keys", "indexeddb_databases"}}`. `?keys=coins&keys=level` (each key its own parameter, since keys can hold commas) answers only those localStorage keys, with `missing_keys` naming the ones it doesn't have, and `indexeddb_databases: null`. |
| `PATCH /games/:slug/saves/:player_id` | Change some localStorage keys: `{"local_storage_items": {"coins": "500", "tutorial_seen": null}}`, each key's new text, `null` removing it. The rest of the save stays as it is. |
| `PUT /games/:slug/saves/:player_id` | Replace the whole save: `{"local_storage_items", "indexeddb_databases"}`, both in full (`[]` when the game keeps nothing in IndexedDB). |
| `DELETE /games/:slug/saves/:player_id` | Reset it: the save becomes empty, so the game starts fresh on every device. |
| `GET /games/:slug/saves/:player_id/copies` | Its earlier versions, newest first: `save_copies`, each `{"id", "saved_at", "copy_reason", "size_bytes", "is_current_save", "version_id", "sha256"}`. |
| `GET /games/:slug/saves/:player_id/copies/:save_copy_id` | One earlier version: `{"save_copy": {…the same, "local_storage_items", "missing_keys", "indexeddb_databases"}}`, whole or with `?keys=`. |
| `POST /games/:slug/saves/:player_id/copies/:save_copy_id/restore` | Make it the save again. |

- **Every change** (change, replace, reset, restore) answers `{"save", "kept_save_copy_id", "next_steps"}`: the save as it is now, and the earlier version that holds what it replaced, which `restore` brings back. A copy is kept first unless the save it replaces was your own last change (its copy from before that is still there), so changing a save again and again never pushes out the player's own copies; `kept_save_copy_id` is then `null`, as it is when nothing changed. When it isn't `null`, it always names a copy that's kept: the copy a change adds is never the one dropped to stay at five. A change to some keys is made to the save as it is when the change lands, so two changes at once, or the player's game saving meanwhile, never undo each other. A change or replace makes a save for a player who has none; a reset needs one (`no_save`).
- **It reaches the player's devices with no question.** The save's `changed_by_kind` becomes `developer` (it's `player` when the game saved it). A game the player has open takes your save the next time it saves or when the player comes back to its tab, with no question, keeping that device's progress since its last save as an earlier version: it reloads with it, unless it listens with `Zaisma.saves.on("developerChange")`, when Zaisma writes your save into the game's storage under the running game and the game rereads it, with no reload (the reload stays the fallback when the game holds a database open). A game opening later takes it like any newer save, straight away. Whether the player can go back is the game's own rule.
- **How a save is stored:** one text, `{"save_format_version_number": 1, "local_storage_items": {…}, "indexeddb_databases": […]}`, always those three keys in that order and localStorage keys sorted, so the same save always has the same `sha256` (of that text). Answers give `local_storage_items` and `indexeddb_databases`; the number tells later formats apart. A save or copy from before this format is rewritten into it the first time it's read (by the player's game, `get_save`, `get_save_copy`, a restore or an export), with nothing in it changed, so its `sha256` changes once. A save landing at that moment always wins over the rewrite.
- **saved_at and version_id:** `saved_at` is when the save was last saved or changed. `version_id` is the game version that saved it, as the player's game page reported it: `null` for a save you changed, replaced or reset, and for one from before Zaisma kept it; a restored save has the restored copy's. A copy has its own. It's a label, never a check: a save is never refused over it.
- **Values are text**, as localStorage holds them: `"500"`, not `500`, and a list or object as the JSON text the game stores.
- **IndexedDB databases** are as the game domain script stores them (`packages/sdk/saves.js`), with IndexedDB's own names: `{"name", "version", "stores": [{"name", "keyPath", "autoIncrement", "indexes": [{"name", "keyPath", "unique", "multiEntry"}], "records": [[key, value]]}]}`. `keyPath` is `null` when keys are kept beside the values, so each record's `key` is its key; otherwise it's where the key is in the value, and the record's `key` is only a copy of it. Values beyond JSON are tagged `{"$z": [kind, …]}`, and what's inside a tag (a map's entries, a set's items, an object's values) is written the same way. Change databases only inside their records' values.

  | Tag | Stands for | Written as |
  | --- | --- | --- |
  | `num` | A number JSON can't hold: `-0`, `NaN`, `Infinity`, `-Infinity` | `["num", "-0"]` |
  | `undef` | `undefined` | `["undef"]` |
  | `bigint` | A BigInt | `["bigint", "12345678901234567890"]` |
  | `date` | A Date | `["date", time in ms]`, the time a `num` tag for an invalid date |
  | `regexp` | A RegExp | `["regexp", source, flags]` |
  | `bytes` | An ArrayBuffer | `["bytes", base64]` |
  | `view` | A typed array or a DataView | `["view", kind, base64]`, kind one of `Int8Array`, `Uint8Array`, `Uint8ClampedArray`, `Int16Array`, `Uint16Array`, `Int32Array`, `Uint32Array`, `Float32Array`, `Float64Array`, `BigInt64Array`, `BigUint64Array`, `DataView` |
  | `blob` | A Blob | `["blob", type, base64]` |
  | `file` | A File | `["file", type, base64, name, lastModified in ms]` |
  | `map` | A Map | `["map", [[key, value], …]]` |
  | `set` | A Set | `["set", [item, …]]` |
  | `obj` | An object with its own `$z` key | `["obj", the object]` |

- **Replacing a save** (`PUT`, `replace_save`) takes only databases a browser can restore, and answers `bad_indexeddb_databases` with the exact place in `field` (like `indexeddb_databases[0].stores[1].keyPath`) otherwise:
  - **A database** has exactly `name`, `version` and `stores`. Its `name` isn't empty, is there once, and has no "cache" in it (in any case), since saves leave those out. Its `version` is a whole number from 1 to 9007199254740991.
  - **A store** has exactly `name`, `keyPath`, `autoIncrement`, `indexes` and `records`, with a `name` once in its database. `keyPath` is `null`, a key path (`""` for the whole value, or names joined by dots, like `"player.id"`), or a non-empty list of key paths. `autoIncrement` is `true` or `false`, and can't be `true` with a list or `""`.
  - **An index** has exactly `name`, `keyPath`, `unique` and `multiEntry`, with a `name` once in its store. Its `keyPath` is a key path or a list of them, never `null`. `unique` and `multiEntry` are `true` or `false`, and `multiEntry` can't be `true` with a list.
  - **A record** is `[key, value]`, and both read back by the tag table: a known tag, with that tag's fields (a `view`'s bytes fill whole items). With a `null` `keyPath`, the key must be one IndexedDB takes: text, a number (not `NaN`), a valid date, binary data (`bytes` or `view`), or a list of those. Otherwise the value must hold such a key at its `keyPath`, unless `autoIncrement` is `true` and nothing is there.
- **The cursor** is opaque: pass `next_cursor` back as it came. Anything else is `bad_cursor`.
- **Earlier versions:** up to 5 per player per game, kept about once an hour while playing (`copy_reason` `hourly`) and whenever progress was about to be lost: the account's, replaced by another device's progress played more recently (`account_lost`); a save that shrank to under half (`smaller`); a device's progress older than the account's (`device_lost`, its `saved_at` when that device last played); a change of yours (`developer`); or the player going back to an earlier version in the game (`restore`, through `Zaisma.saves.restoreCopy`). Those outlast hourly copies for 30 days. More reasons may come: show nothing for one you don't know.
- **In the game:** a game that draws its own save screens uses the SDK's `Zaisma.saves` (the reference is `packages/sdk/zaisma.d.ts`, served beside the SDK as `_zaisma/v1.d.ts`): `listCopies()` (`{ saveCopies }`, each with `savedAt`, `copyReason` and `versionId`), `getCopy(saveCopyId)` and `restoreCopy(saveCopyId)` reach the signed-in player's own earlier versions (going back keeps the save it replaces as a `restore` copy and reloads the game); `on("conflict")` hears when two devices' progress differed, the most recently played won and the other was kept, so the game can offer the other one (`{ winnerKind, keptSaveCopy }`, `winnerKind` `this_device` or `account`); and `on("developerChange")` takes your changes in place (`{ savedAt, keptSaveCopy }`). `Zaisma.player.offerAccount()` shows guests the "Keep your progress" card at the game's moment, at most once a visit and not for 3 days after Not now (`account_offer_enabled` only turns off the card that shows by itself after 5 minutes).
- **Limits:** a save is up to 5 MB (`save_too_big`); `keys` takes up to 100 keys.
- **What counts toward the 5 MB:** the save's whole stored text: every localStorage key and its text, and every record of every IndexedDB database the game's site keeps, as JSON, with binary data and files as base64 (a third bigger than their bytes). What's never progress is skipped: databases with "cache" in their name (any case), like Unity's `UnityCache`, and in an engine's file system (Emscripten's `FILE_DATA` store keyed by path, which Godot's `/userfs` and Unity's `/idbfs` use), files in a folder with "cache" in its name and `.log` files in a `logs` folder, like Godot's `user://logs`. A save put back on a device leaves that device's own skipped files where they are.
- **Past it:** copying stops for that player, and their progress stays only in that browser. The player sees one plain line, once per game on that device. You hear once per version: the `saves_over_limit` alert, an `alert_raised` event and your inbox; `get_stats`' `over_limit_saves` counts the players and names the largest save's biggest keys and stores. It's rarely progress: usually something the game keeps without meaning to, like Godot's `user://` (the `/userfs` database) holding screenshots, `.tres` resources, files downloaded with `HTTPRequest` or resource packs, Unity's `persistentDataPath` (`/idbfs`) holding downloads, cached files or textures in localForage, logs, or one key rewritten under a new name each session. Keep those out of storage the save copies (a database with "cache" in its name, or memory), trim them, and publish a new version. A game with cloud saves off doesn't read saves, so changes there are refused (`cloud_saves_off`); reading still works. Guests have no saves here: their progress stays in their browser.
- **Where they don't work:** on a tester link, or a Zaisma with no accounts, both the `Zaisma.saves` calls and `Zaisma.player.offerAccount()` fail with `error.code` `cloud_saves_not_here`. Nothing to fix: the game saves in the browser as usual, and cloud saves work on its own page on Zaisma.

## Player feedback

A player tells you what they think from inside your game, without leaving it, straight to you: no AI reads or sorts it on the way. Nothing of it shows while they play. **Send feedback** leads the guide's menu for the game they're in and opens the feedback sheet; your own menu opens the same sheet straight over the game (`Zaisma.page.openFeedback`); and leaving after 10 minutes of play, or with moments marked, asks **How was it?** once per game. **F8**, or holding the Z on a touch screen, marks a moment while they play: its picture and time, with Marked from Zaisma's corner, and nothing opens. They put words to their marks later, in the guide or as they leave.

Each piece carries what they picked (`feedback_kind`: `loved_this`, `idea`, `something_off`, or `how_it_went` from the leave step with `how_it_went` `good`, `okay` or `bad`), what they wrote (up to 1,000 characters; contact details and links are refused as they type), the picture of the game as it was when they opened the guide or your menu (`picture_url`), the moments they marked and sent (`marks`, up to 5, each `at_session_sec` and `picture_url`), where your game said they were (`game_context`: its `facts`, each `name` and `text`, in the order the game gave them), the `version_id`, `device_kind`, `browser_name` and `session_duration_sec`. Never who sent it: `is_from_guest` says only whether you can answer. A player sends up to 10 a day to one game.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/feedback?cursor=` | `get_feedback`: newest first, 50 at a time (`next_cursor` continues): `feedback_entries`. |
| `GET /games/:slug/feedback/:feedback_id/pictures/:picture_name` | A picture as a JPEG: `moment`, or `mark-0` to `mark-4`. Each `picture_url` is this address; fetch it with the same key. |
| `POST /games/:slug/feedback/:feedback_id/reply` | `reply_to_feedback`, `{ reply_text }`: answers the player once, in their Zaisma inbox; answers `replied_at`. A guest's, or one older than 90 days, can't be answered (`feedback_from_guest`). |
| `POST /games/:slug/feedback/:feedback_id/report` | `report_feedback`, `{ report_reason }`: that player's feedback to your game stops, and they're told only that it isn't taking theirs. `abusive` does only that; `real_life_threat`, `personal_details` and `sexual` also reach Zaisma as a report about that player. Answers `reported_at`, `is_sender_stopped` and `is_sent_to_zaisma`. |

The `feedback_sent` webhook event carries each piece as it arrives, and your inbox hears at most once a day per game. Who sent a piece is cleared after 90 days, and the piece and its pictures go after 180.

In your game:

- `Zaisma.page.setFeedbackContext(gameContext)` says where the player is, so it goes with whatever they send: up to 8 facts, each name up to 40 characters and each value (a string, number or `true`/`false`) up to 100. Kept until you call it again; `{}` clears it.
- `Zaisma.page.openFeedback({ gameContext })` opens the sheet from your own menu, right after the player's own press (otherwise `feedback_not_opened`). It resolves once they send it, and fails with `feedback_not_sent` when they close it. You never learn what they wrote.
- Both fail with `bad_game_context` for an object they can't take; off Zaisma's page `openFeedback` fails with `not_on_zaisma` and `setFeedbackContext` does nothing.
- A game that needs F8 turns the mark off with `Zaisma.page.setGameView({ markMomentEnabled: false })`.

```js
Zaisma.page.setFeedbackContext({ map: "Docks", round: 4 });
feedbackButton.onclick = () => Zaisma.page.openFeedback().catch(() => {});
```

## The inbox

Every signed-in account has an inbox at zaisma.com/inbox, with a count on the top bar of every page; guests have none. It never carries messages between players. **For you** holds big updates and events from games the account favorited, what came of its reports, and account security and legal notices. **Your games** holds a developer's: a game paused, taken down or back, its hosting near its end or its game server's error, credit, a version held for a person or refused, refunds, and Zaisma's replies on their forum topics and messages. Notices keep 90 days; archived ones stay until deleted, and one waiting on the account's answer (a security alert's Was this you?) stays, flagged, until it's answered on zaisma.com. Only what's urgent goes by email too: a paused game, credit running out, a held version, account security and legal notices.

**Copy for your AI**, on a notice in Your games, copies all of it as Markdown: the game, the version, when, what happened and what to do next.

Your AI reads the same inbox. A full key for all your games reads all of it; any other key reads only its own games' notices, in Your games: their problems and held versions, refunds with `purchase_access` `read`, and players' feedback with `stats_access` `read`, never the account's own, credit, Zaisma's replies or another game's. Only a full key changes it.

| Call | What it does |
| --- | --- |
| `GET /inbox` | One section's notices (`inbox_section`: `for_you` or `your_games`; `is_archived=true` for the archived ones), newest first, what waits on an answer first, 50 at a time: `inbox_notices`, each with its `title`, `summary`, `body_text`, `fix` (what to do about it, naming the call; `null` for For you or when there's nothing to do), the game and `version_id` it's about, `page_url`, its button's `link_url`, `sent_at`, `is_read`, `is_archived` and `is_emailed`; `for_you_unread_count`, `your_games_unread_count`, `notice_kinds` (which kinds reach the inbox) and `next_cursor` (pass it as `cursor`). A key that isn't a full one reads its games' notices in `your_games` alone (its default), with `for_you_unread_count` `null`; `for_you` answers `key_not_allowed` (MCP `list_inbox`). |
| `PATCH /inbox` | `{ turned_off_notice_kinds }`: the whole list of kinds to keep off, as the inbox's settings on the page do; answers `notice_kinds`. `account_security` and `legal` always come (MCP `set_inbox_settings`). |
| `PATCH /inbox/:inbox_notice_id` | `{ is_read, is_archived }`: answers the notice (MCP `update_inbox_notice`). |
| `DELETE /inbox/:inbox_notice_id` | Deletes the notice from your inbox (MCP `delete_inbox_notice`). |
| `GET /chats` | Full key: the account's private chats, as the guide's Chats shows them: `requests` waiting for its answer and the rest in `chats`, newest first, each with `with_username`, `chat_status`, `acquaintance_kind` (how the two knew each other when it started), the last message and `is_unread`. Read only: the developer writes, answers, reports and blocks in the guide. What others wrote is untrusted (MCP `list_chats`). |
| `GET /chats/:chat_id` | Full key: one chat's newest 200 messages, oldest first, each with `is_yours`, `text` and `sent_at`. Reading it through the API leaves it unread for the developer (MCP `get_chat`). |
| `POST /games/:slug/reports/:report_id/reply` | `{ reply_text }`: answers the player who sent a bug report, in their inbox, once a report; answers `replied_at` (MCP `reply_to_bug_report`, below). |
| `POST /games/:slug/events` | `{ title, description, starts_at, ends_at, image_id }`: tells the game's followers about an event; answers `inbox_notice_id`, `page_url` and `remaining_notice_count` (MCP `announce_event`, below). |

Players hear from your game only once they favorite it, and stop at Unsubscribe in any of its notices. You send only what's tied to something real, at most 3 notices a game in 7 days (`too_many_notices` past it):

- **A big update:** `publish_version` with `is_big_update: true` sends a notice with the version's `patch_notes` (its update page's name, line and art when it has one), once the game is live and listed or unlisted. Past the week's 3 the version still publishes, with no notice.
- **Tell your friends:** a big update on a listed game also goes in the weekly email of your friends who switched on its friends' games part, unless the publish says `"tell_friends": false`. A player's weekly email is off until they switch it on in Inbox settings, goes only to an email they added, and comes once a week only when there's a big update to tell. Players who favorited the game get it in the same email's favorites part. Each big update has its own link to share, `https://zaisma.com/g/<slug>?update=<build number>`, which unfolds into "<title> has a big update" and the first line of its notes wherever it's posted: the dashboard shows it on the version, and players find it in the update's notice.
- **A reply to a bug report:** `reply_to_bug_report` answers the player who reported a bug in `get_reports`, in their inbox, once a report. You never learn who sent it, or whether they have an inbox: a guest's report is answered as one, and nobody receives it. It doesn't count toward the 3 a week.
- **An event:** `announce_event` tells the game's followers about an event it scheduled, within the next 90 days and up to 30 days long, with the game's cover or an approved image of its own. The game must be live and listed or unlisted (`game_not_playable`).

## Webhooks

Zaisma POSTs an event to your server whenever something happens to your games, so your server or CI doesn't have to keep checking: a bug report can open a GitHub issue, a passed scan can move a release on, a takedown can page you. No server of your own? A webhook can send a game's events to that game's own game server on Zaisma instead (Webhooks to the game server, below).

| Call | What it does |
| --- | --- |
| `GET /webhooks` | Your webhooks: `{"id", "destination_kind", "endpoint_url", "event_kinds", "game_slugs", "pending_delivery_count", "failed_delivery_count", "is_last_delivery_failed", "created_at", "updated_at"}`. `is_last_delivery_failed` is true when the webhook's last real event failed every try; changing the webhook clears it. |
| `POST /webhooks` | Make one: `{"destination_kind"?, "endpoint_url", "event_kinds", "game_slugs"?}`, or for a game server `{"destination_kind": "game_server", "event_kinds", "game_slugs": ["<its slug>"]}`. Up to 10. Answers with the `webhook` and its `signing_secret`, shown only this once, and `next_steps` (`test_webhook`). |
| `PATCH /webhooks/:id` | Change `destination_kind` (with an `endpoint_url` when it becomes `endpoint_url`, and one game in `game_slugs` when it becomes `game_server`), `endpoint_url`, `event_kinds` (the whole list) or `game_slugs` (the whole list, or `null` for every game), or `{"replace_signing_secret": true}` for a new secret, answered once as `signing_secret`; by default the old one stops working at once. Events still being tried go to the new address with the new secret. |
| `DELETE /webhooks/:id` | Delete one for good, with what was still on its way to it; answers `removed_webhook_id`. |
| `POST /webhooks/:id/test` | Send it a `test` event now, tried once, and answer the `delivery`: `delivered` when your server answered 2xx (or the game server's `onWebhook` finished without an error), else `failed` with why. |
| `GET /webhooks/:id/deliveries?cursor=` | What was sent to it in the last 30 days, newest first, 20 at a time (`next_cursor` continues): each `webhook_event` as sent, `delivery_status` (`pending`, `delivered` or `failed`), `attempt_count`, `last_attempt_at`, `next_attempt_at` and `failure_message`. |

- **destination_kind:** `endpoint_url` (the default), signed POSTs to `endpoint_url`; or `game_server`, the game's own game server on Zaisma, which has no `endpoint_url` (`null`).
- **endpoint_url:** https on a name (no IP addresses, user names or `#fragment`), and not on Zaisma's own domains. Up to 500 characters.
- **event_kinds**, any of:
  - `bug_reported`: report triage sorted a player's report as a bug, the same ones `GET /games/:slug/reports` lists (never child-safety reports, and never who sent them).
  - `player_reported`: Zaisma passed you a report about one of your game's players (bullying, cheating and other behavior that's your game's call), the same ones `GET /games/:slug/reports` lists as `player_reports`. Sent to a game server, it lets your game moderate by itself.
  - `scan_status_changed`: a version's scan finished (`approved`, `held` or `rejected`), or Zaisma changed its `scan_status` later: a person approved or rejected it, a report paused it, image matching held it.
  - `live_version_changed`: players get another version: you published or rolled back, it went live at its `scheduled_publish_at` or as soon as it passed, a report put players back on the version before, or a person put it back after checking.
  - `review_status_changed`: Zaisma held or took down the game, or put it back (`game.review_status` and `game.review_reason` say which and why).
  - `country_blocks_changed`: Zaisma blocked the game for players in one country on a notice under that country's law, or lifted it (`game.country_blocks` says which countries and why).
  - `game_server_error_found`: a new distinct error in the game's own game server (a handler threw or didn't start, or a call ran on too long), once per error per version, never per occurrence, within about 5 minutes. `game_server_error` is the error as `GET /games/:slug/stats` lists it, and `version` the version it happened in. At most 20 a game a day; past that, errors only show in the stats. An error `onWebhook` threw goes only to webhooks with an `endpoint_url`, never back to the game server, so a broken `onWebhook` can't feed itself.
  - `alert_raised`: one of the game's hosting alerts appeared (see Alerts): `hosting_nearly_paused`, `hosting_budget_nearly_used`, `hosting_paused`, `free_rooms_stopped`, `second_free_allowance_started`, `credit_low`, `database_nearly_full` or `database_full`, within about 5 minutes: each at most once a month, except a pause once per pause, a budget's heads-up once per budget and `credit_low` once per top-up. Or `saves_over_limit`, at once, when the first player's save on a version goes past the limit (`version` is that version), once per version. Or `browsers_closing_game`, `slows_over_time`, `slow_on_devices` or `version_got_worse`, once a version each. `alert` is the alert as `alerts` lists it. It covers every alert kind, including ones added later, so switch on `alert.kind`.
  - `security_alert`: one of your own account's security alerts (see Your account's activity): `security_event` is the event as `GET /activity` lists it. About your account, not a game, so `game` is `null`, and it only reaches webhooks for every game (`game_slugs` `null`) at an `endpoint_url`, never one limited to games or a game server.
  - `account_deleted`: a player who played the game, or signed in to one of your sign-in apps, deleted their Zaisma account. `account_deletion` says who (`player_id`): erase what you keep about them. Zaisma erases their rows from the game's own database itself unless `account_deletion.deleted_account_erase_enabled` is `false` (the game's setting; always `false` about a sign-in app). One event per game they played and per sign-in app they used; for a sign-in app, `game` is `null` and `sign_in_app` says which, and it only reaches webhooks for every game (`game_slugs` `null`) at an `endpoint_url`, never one limited to games or a game server.
  - `purchase_completed`: a player bought an item, or you granted one (see Getting purchases to your game). `purchase` is the purchase as `GET /games/:slug/purchases/:purchase_id` answers it, with its `receipt` and `game_account_id`: the record to credit a game's own account from, sent even when no game is open. Sent whatever the game's `purchase_delivery`.
  - `purchase_refunded`: a purchase or grant was refunded or charged back. `purchase` is the purchase, whose `purchase_status` says which; take back what your refund policy says.
  - `feedback_sent`: a player told you something from inside the game (see Player feedback). `feedback` is the piece as `get_feedback` lists it.
- **game_slugs:** only events about these games; leave it out, or `null`, for every game you have and will make. A webhook to a game server takes exactly one: the game whose server it is.
- **The event** is the body, JSON: `{"id", "kind", "created_at", "game", "version", "bug_report", "player_report", "game_server_error", "alert", "account_deletion", "sign_in_app", "security_event", "purchase", "feedback"}`. `created_at` is when Zaisma made it. `game`, `version`, `bug_report`, `player_report`, `game_server_error`, `alert`, `sign_in_app`, `security_event` and `purchase` are exactly what `GET /games/:slug`, `GET /games/:slug/versions/:id`, `GET /games/:slug/reports`, `GET /games/:slug/stats`, the game's `alerts`, `GET /sign-in-apps`, `GET /activity` and `GET /games/:slug/purchases/:purchase_id` answer for them, as they are when it's sent, or `null` when the event isn't about one (a `test` event has them all `null`); `account_deletion` is `{"player_id", "deleted_account_erase_enabled"}` on an `account_deleted` event, else `null`. The embedded objects follow the API's own rule: fields are added, and one is only ever retired with notice. These v1 webhooks keep for good, so a consumer can rely on them: the game's `slug`, `title`, `visibility`, `review_status`, `review_reason`, `country_blocks` and `deleted_account_erase_enabled`, and the version's `id`, `scan_status`, `is_live`, `review_reason` and `findings`. New kinds and fields can be added, so ignore ones you don't know.
- **Signatures** follow [Standard Webhooks](https://www.standardwebhooks.com), so its libraries check them in one call, in any language. Each request has `webhook-id` (the event's `id`, the same on every try), `webhook-timestamp` (Unix seconds) and `webhook-signature`: `v1,` and the base64 HMAC-SHA256 of `<webhook-id>.<webhook-timestamp>.<body>`, keyed by the bytes the base64 after `whsec_` in your `signing_secret` stands for. Check it against the body exactly as it came, and turn away timestamps more than 5 minutes off.
- **Answer 2xx within 10 seconds** to take an event. Anything else (or no answer, or a redirect, which isn't followed) is tried again after 5 minutes, 30 minutes, 2 hours, 8 hours and 24 hours, then it has failed; `failed_delivery_count` and the deliveries list show it for 30 days. Do slow work after answering.
- **Events can come twice or out of order.** Skip an `id` you've already had, and take the state from the event's objects rather than from the order they came in: compare `created_at` before overwriting newer state.
- Deleting your account deletes your webhooks.

A GitHub issue for every bug report needs nothing on Zaisma's side but a webhook: a small server of your own (a Cloudflare Worker, say) checks the signature and calls GitHub's API with your own token, which never leaves your server.

### Webhooks to the game server

With `destination_kind` `game_server`, a webhook hands its game's events to that game's own game server on Zaisma, so a game with no server of its own still gets a Discord post or a GitHub issue. Its live version's `onWebhook(event, server)` gets the same JSON a signed POST carries, with `server.database` and `server.secrets` like `onRequest`, and calls Discord, GitHub or anything else with plain `fetch()`, to the hosts in `game_server_allowed_hosts`, with the tokens you keep as the game's secrets. Zaisma makes no formats for other services: your code writes the post.

```js
// zaisma-server.js; set_secret DISCORD_WEBHOOK_URL, and game_server_allowed_hosts ["discord.com"]
export default {
  async onWebhook(event, server) {
    if (event.kind !== "bug_reported") return;
    const response = await fetch(server.secrets.DISCORD_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: `Bug in ${event.game.title}: ${event.bug_report.summary ?? event.bug_report.player_text}` }),
    });
    if (!response.ok) throw new Error(`Discord answered ${response.status}`);
  },
};
```

The same handler can post a crash (`event.kind === "game_server_error_found"`, with `event.game_server_error.message`) or a heads-up before the game's hosting pauses (`"alert_raised"`, with `event.alert.message`).

- **Finishing without an error counts as delivered.** Throwing, or taking over 10 seconds, is a failed try, tried again on the same schedule as any webhook; `failure_message` says what it threw, and the error is with the game server's others in the stats. Events can come twice, so skip an `event.id` you've already handled.
- **Nothing runs while the game can't be played:** with no live version, or while Zaisma holds or has taken it down, its events wait and fail like any other try. For a takedown to reach you, point a webhook at a server of your own.
- **Each event counts as one of the game's requests**, on the game's hosting meter. So `hosting_paused` never reaches a game server (a paused game takes no requests); a server of your own hears it.
- **The same code runs on your own server.** The Node runner takes signed POSTs at `https://<your server>/v1/webhooks`, checks them with the webhook's `signing_secret` in the `ZAISMA_WEBHOOK_SIGNING_SECRET` environment variable, and calls the same `onWebhook`. An event about another game is skipped (answered 204 untouched). An `account_deleted` event about its game whose `account_deletion.deleted_account_erase_enabled` is `true` first erases the player from the runner's local database, the way Zaisma does from its own, so a game server with no `onWebhook` takes those events too; on Zaisma, an `account_deleted` event counts as delivered to a game server with no `onWebhook`, since Zaisma erases the rows itself. `verifyWebhook` and `runWebhook` answer `{ error: { code, message, fix } }` when they don't take an event: `missing_headers`, `too_large` (a body over 16 MiB, `WEBHOOK_LIMITS.maximumEventSizeBytes`), `old_timestamp`, `bad_signing_secret`, `bad_signature`, `not_an_event`, `no_webhook_handler` or `game_server_error`. Move the webhook with `PATCH /webhooks/:id` and `{"destination_kind": "endpoint_url", "endpoint_url": "https://<your server>/v1/webhooks"}`.

## Tester links

Secret links that open the game for anyone who has them, whatever its visibility, so a private or draft game can be played before it's public, and an update before players get it. Testers need no account. Make one per group (your team, playtesters, a streamer) and name it for them, so you can turn one off without the others.

Before a build reaches testers, try its online play on your own computer: `npx @zaisma/cli play-locally` in the game's folder runs it and its game server with a test bench, no key needed, holding the game server to the memory, CPU and modules a copy has on Zaisma's rooms, so one that fails there fails here first, with the same line (README, "Play it on your own computer"). Test with as many players as a room holds: add them blind, with nothing drawn, and look through one (README, "Blind players"). When it starts, it asks npm whether a newer bench is out and, if one is, says so in one line: run it again to use it, or, where your project or computer installed an older one, the `npm install` that moves it up. Offline, or on the latest, it says nothing and never waits.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/testers` | The links that aren't turned off: `{"id", "name", "link_url", "version_choice", "picked_version_id", "current_build_name", "ends_at", "created_at", "last_opened_at"}`. `current_build_name` is the build its testers get now, like `Build 12` (`null`: nothing yet), and `next_build_name` a newer one it points at that they get once its review passes (`null`: none). `last_opened_at` is when someone last opened it (to the hour), or `null`. A link past its `ends_at` is still listed, so you can give it a new end date. |
| `POST /games/:slug/testers` | Make one: `{"name"}`, 1 to 60 characters, and optionally `version_choice`, `picked_version_id` and `ends_at`. Up to 50 per game. Answers with the `tester`. |
| `PATCH /games/:slug/testers/:id` | Change its `name`, `version_choice`, `picked_version_id` or `ends_at`; leave out what stays, and `"ends_at": null` takes the end date away. Testers keep the same link and their progress. Answers with the `tester`. |
| `DELETE /games/:slug/testers/:id` | Turn one off for good; answers `removed_tester_id`. It stops opening the game straight away, and players who came through it are let go from their multiplayer matches within about 10 seconds. A game already open in their browser keeps running until they leave or reload. Make a new one to let that group back in. |

- **What it opens:** `version_choice` is `live` (the version players get; the default), `newest_passed` (the newest version that passed the scan, published or not, so testers follow your uploads) or `picked` with `picked_version_id` (one version that passed; Zaisma keeps it while the link is on, but a draft nobody publishes is still deleted after 30 days).
- **Until when:** `ends_at` is an ISO time up to a year ahead, or `null` (the default) to keep it on until you turn it off. Past it, the link says it ended.
- **Which build:** each version has a `build_name`, `Build` and the game's count of uploads (`Build 14`), and the tester's page shows the same name with the day it was published, a picked build marked as the one you chose, and nothing else about it.
- A link looks like `https://zaisma.com/t/<secret>`: the game page with the game, marked as a test and kept out of search engines. The secret never appears in a game address: the game runs at the game's fixed tester address, `https://<slug>--tester.zaismausercontent.com/`, which opens only in a browser the tester link let in (a cookie that lasts a play session; the link opens it again). So testers' progress survives a new link.
- Multiplayer works through a link that opens the live version: room invites and `Zaisma.rooms.list()` links point back to the tester link, not the public page. The game page's room list isn't shown on tester links. A link that opens a version players don't have yet plays alone (no player passes; a join answers `no_online_play_in_preview`), so a test build never reaches the live version's rooms, game server or data. Test online play on your own computer first: your game server runs there the same way (see Run your game server yourself in the README). For testers elsewhere to play it online before players get it, make a second game, keep it private, publish the version there and share that game's tester link: it has rooms and data of its own. Test releases with their own data come later.
- Testers' progress stays in their browser (no cloud saves), and the game stays off their Continue playing.
- With no version to open yet, the link says there's nothing to play. A held or taken-down game is closed to testers too.
- Browsers that won't keep a cookie inside another site's page (Safari before 26.2) say so and ask to update or use another browser.

## Bot matches

Test a game's online play with nobody else: `npx @zaisma/cli play-locally --bot-player-count 4 --match-duration-sec 60` starts the bench without a browser, opens the game as four players in the Chrome on this computer (`CHROME_PATH`, the system's, or one Playwright or @puppeteer/browsers downloaded), each a page of its own and a real player to the room, lets them play for a minute, stops, and says what each saw. The first player joins a room as the game does by itself; the others are opened to that room. Each plays as the same bench player every run, `Bot 1`, `Bot 2` and on, made the first time, so what the game saves for them carries over from one match to the next, as a returning player's does. A game whose game server runs no rooms (it answers requests, schedules or webhooks, with no `setup`) is played the same way without them: nobody waits for a room, and the room problems below aren't asked of it.

Nobody is at the keys, so the game plays its own player as a bot there. With [`@zaisma/bots`](https://www.npmjs.com/package/@zaisma/bots), `botMatch()` answers `{ botPlayerIndex, botPlayerCount, matchDurationSec }` in a page the command opened and `null` everywhere else (a player's game, a tester's, the bench with someone at the keys, any address but this computer's own), and `createBotPlayer({ bots, driver, playerId, net })` plays the player's own character through the game's own controls; the piece's README has the few lines it takes. A game without the piece does the same by hand: before the page's first script runs, the command leaves `zaismaBotMatch = { bot_player_index, bot_player_count, match_duration_sec, report: null }` on it, and reads `zaismaBotMatch.report` when the match is over.

The last line is `PASS` or `FAIL` (exit code 6), and `--json` answers the match as one object:

| Field | What it is |
| --- | --- |
| `is_ok` | Whether the match passed: no `problems` |
| `bot_player_count`, `match_duration_sec` | As asked |
| `has_rooms` | `false` for a game whose game server runs no rooms |
| `room_code` | The room the first player was in at the end, or `null` |
| `bot_players` | One for each player, in the order they joined (below) |
| `problems` | What failed, each `{ code, message, field, fix }` |

One player is drawn, the first to join, and the rest play blind: the same game at the same pace with nothing drawn, so a match of eight costs little more than a match of two (README, "Blind players"). `--shown-player-count` draws more of them, or none with `0`, the steadiest match: Chrome draws on the processor here, so one drawn player of a heavy game takes much of it from the rest. A match with blind players says nothing about how the game looks or how fast it draws for them.

Each of `bot_players`: `player_number` (the bench's), `is_blind` (whether it played with nothing drawn), `player_id` (the bench player it played as, the same every run), `room_code` (`null`: in no room), `has_bot_player` (whether the game gave its player to a bot), `step_count`, `travelled_m` (how far its character really went), `other_player_count` (the most other players it had in the room at once), `correction_count` and `snap_count` (times whoever runs the room saw its character somewhere else; snapped: too far to ease), `late_input_tick_count` (steps its inputs came too late for), `mismatch_count` and `mismatch_fix` (the game and whoever runs the room share different things), `error_count` and `first_error_message` (errors nothing caught, anywhere in its page), `console_error_count`, and `frame_count`, `average_frame_duration_ms`, `worst_frame_duration_ms`. Chrome draws without the computer's GPU here, so frame times say how the drawn players compare, not how the game runs on a player's device; a blind player's are its steps' alone.

| `problems` code | What happened |
| --- | --- |
| `bot_player_not_played` | A player's game never gave its player to a bot |
| `bot_player_not_stepped` | It made a bot player and never stepped it |
| `bot_player_not_in_room` | A player joined no room: the game waits for a press before it joins (never for a game with no rooms) |
| `bot_players_apart` | The players ended in different rooms |
| `bot_player_alone` | A player saw no other player, though there were others (never for a game with no rooms) |
| `bot_player_mismatch` | A player's game and whoever runs the room share different kinds, fields or `ticksPerSec` |
| `bot_player_error` | A player's page had an error nothing caught |

Corrections, late inputs and frame times are numbers to read, never a failure. The command's own refusals: `bad_bot_player_count`, `bad_shown_player_count`, `bad_match_duration_sec`, `flag_not_for_bot_match` (`--on-network` and `--no-open` aren't for a match), `no_chrome`, `bench_not_started`, `game_server_not_started` and `bot_match_not_run`.

## Play it long before publishing

Whether a game piles something up the longer it's played, which is what makes a phone's browser close it, before players meet it: `npx @zaisma/cli play-long` in the game's folder. It plays the game for ten minutes in the Chrome on this computer with nobody at the keys, clears up its memory before each reading so what's left is what the game really holds, and says what kept growing, where in the code it was made and how to let go of it. It counts and judges as Zaisma does for players' plays (When a game goes wrong on players' devices, above). It's advice: it needs no key, sends nothing to Zaisma, and nothing about uploading or publishing waits for it.

A game that plays its own player as a bot does; any other is walked, jumped and clicked about by the usual keys, and any Play, Continue or Close button that shows is pressed.

| Flag | What it is |
| --- | --- |
| `--play-duration-min` | How long it plays: 4 to 60 minutes, 10 unless given. Longer finds slower growth |
| `--bot-player-count` | How many players: 1 to 8, 1 unless given. The first is the one measured |

The last line is `PASS` when nothing kept growing and `ADVICE` when something did; the exit code is 0 for both. `--json` answers it as one object:

| Field | What it is |
| --- | --- |
| `is_steady` | Whether nothing kept growing, with no `problems` |
| `play_duration_min`, `bot_player_count` | As asked |
| `growing_things` | What kept growing, the most first: `{ kept_kind, first_count, last_count, first_size_bytes, last_size_bytes, message, fix, place_texts }`, `place_texts` the code that made it, innermost first |
| `script_memory_places` | The code that made the script memory added since the first minute and still held, the most first: `{ place_texts, size_bytes }` |
| `play_change` | Early against late, as in `get_testing_play` |
| `readings` | Each reading: `at_sec`, `frames_per_sec`, `long_frames_per_min`, `event_listener_count`, `kept_things` |
| `script_errors` | `{ error_name, error_place, error_count }` |
| `problems`, `notes` | `{ code, message, fix }` each. Problems: `event_listeners_growing`, `play_slowed`, `game_stopped_answering`, `too_few_readings`, `game_error`. Notes: `played_by_keys`, `drawn_in_software` |

## Try online play before publishing

How a game holds up when it's full and the connections aren't good, before anyone plays it: `npx @zaisma/cli try-online` in the game's folder. It fills a room on this computer with eight bots, each on a connection players really have, lets them play for a minute, and says how it felt to each: smooth, or what kept it from being so, with what's likely behind it and what to do. It judges by the same numbers and says the same words as the game's stats do once it's live (Play quality, above). It's advice: it needs no key, sends nothing to Zaisma, and nothing about uploading or publishing waits for it.

It's a bot match (above) with nobody drawn. A game that plays its own player as a bot does, which tests what the game is really about; in any other, each player walks, jumps and clicks about by the usual keys (W, A, S, D, the arrows, Space, the mouse), once its start button, if it shows one, has been pressed.

Each player's game runs in a browser of its own, as on a computer of its own, but they share this computer's processor and memory. A heavy game with several players can fill it, and then everything arrives late whatever the connection. The match measures that as it runs: when the computer was too busy to be fair, the first line says so, and the lag it caused isn't blamed on the connection or your game.

| Flag | What it is |
| --- | --- |
| `--bot-player-count` | How many players: 2 to 16, 8 unless given. Each runs the whole game on this computer |
| `--match-duration-sec` | How long they play once everyone's in: 45 to 600, 60 unless given |
| `--connection-kind` | `mixed` (unless given): what a room is made of, half of it ordinary. Or everyone on one: `good` (24 ms more each round trip), `ordinary` (70 ms, a little uneven), `weak_phone` (150 ms, uneven, 2% of packets lost and sent again) or `far_away` (240 ms) |

The last line is `PASS` when it felt smooth to everyone and `ADVICE` when it didn't; the exit code is 0 for both, since neither is a failure. `--json` answers it as one object:

| Field | What it is |
| --- | --- |
| `is_smooth` | Whether it felt smooth to every player, with no `problems` |
| `bot_player_count`, `match_duration_sec`, `connection_kind` | As asked |
| `has_rooms`, `room_code` | As a bot match's |
| `judged_player_count`, `smooth_player_count` | Players in the room long enough to say how it felt (30 seconds), and those it felt smooth to |
| `players` | One for each: `player_number`, `player_id`, `room_code`, `connection_kind`, `has_bot_player`, `fault_kind` (`none` when smooth, `null` when too short to say, or one of Play quality's), `median_ping_duration_ms`, `others_behind_duration_ms` (how late everyone else is shown), `freeze_duration_ms`, `pull_back_count`, `jump_count` and `standstill_count` (of the things the game shares), `connection_jump_count` and `connection_standstill_count` (the part of each the connection caused), `drop_count`, `page_late_duration_ms` (how late the player's page got to what was due, in the middle: a few ms on a computer with room for it), `error_count`, `first_error_message` |
| `faults` | What kept it from feeling smooth, the most players first: `{ fault_kind, player_count, message, fix }`. With `is_computer_too_busy`, only what a busy computer can't cause: players pulled back because the browser and the game server worked out a move differently |
| `is_computer_too_busy` | Whether the computer was too busy to play that many players fairly: its processor full for over 10% of the match, or a player's page over 30 ms late. A match that felt smooth all the same still counts |
| `processor_busy_pct`, `processor_full_pct` | How busy the computer's whole processor was on average, and the share of the match it was at least 90% busy; `null` when it couldn't be measured |
| `slowest_call` | The game server's call that took the most of its processor, `{ handler_name, cpu_duration_ms }`, or `null` |
| `notes` | What to know of the match itself, each `{ code, message, fix }` (below) |
| `problems` | What went wrong in it, as a bot match's, and `no_rooms` for a game whose game server runs none |

| `notes` code | What it says |
| --- | --- |
| `not_judged` | Some players weren't in the room long enough to say how it felt |
| `only_connection_measured` | The game shares nothing through `@zaisma/net` 3.6 or newer, so nobody can say whether they jumped or were pulled back: only how the connection held |
| `computer_too_busy` | This computer couldn't play that many players fairly, so the delays, jumps and stops may be its own: try fewer players, or close other programs |
| `computer_shared` | The game froze, which may be all those games running on one computer: try fewer players |
| `played_by_keys` | The game has no bot for its own player, so the usual keys were pressed |

Its own refusals: `bad_connection_kind`, and a bot match's `bad_bot_player_count`, `bad_match_duration_sec`, `no_chrome`, `game_server_not_run`, `bench_not_started`, `game_server_not_started` and `bot_match_not_run`.

## Game invites

Invite a player's Zaisma account to a private or draft game: only the accounts you invite (with you and tester links) open it, and it shows on each invited player's games page, under Invited to play, so they come back to it on Zaisma rather than through a link. A listed or unlisted game opens to everyone already, so it takes no invites (`game_not_private`); an invite on one waits until you make it private or a draft again.

| Call | What it does |
| --- | --- |
| `GET /games/:slug/invites` | The game's invites, newest first: `{"id", "username", "player_id", "invite_status", "invited_at", "accepted_at"}`. Also in `get_game` as `game_invites`. |
| `POST /games/:slug/invites` | Invite one: `{"username"}`, with or without the `@`. Up to 200 per game. Answers the `game_invite` (201 when new; inviting someone already invited changes nothing and answers 200). |
| `DELETE /games/:slug/invites/:id` | Remove one; answers `removed_game_invite_id`. The game leaves their games page and stops opening for them straight away: a browser that has it open needs a fresh way in, which only the accounts still invited get. |

- **Friends are in at once:** an account that's your friend on Zaisma gets the game on its games page straight away (`invite_status` `accepted`). Anyone else gets a notice in their inbox and accepts first (`waiting` until then), so no developer puts a game on a stranger's page.
- **`waiting` says nothing more:** not answered, turned down, or not reaching them (an account younger than the game's `minimum_player_age_years`, or one where either of you blocked the other, never gets the invite or the game) all read `waiting`, so nobody learns an account's age, blocks or answer. A player who turned it down keeps it off their page until you remove the invite.
- **How they play:** the live version, as their own account on the game's page, with cloud saves and Continue playing like any player; a paid game opens to them without buying, as tester links do. Signed out, the game says "This game is private" with Sign in, then brings them back; anyone else signed in sees "Game not found". Nothing changes for your game: an invited player is an account like any other.
- A player removes an invite from their own games page whenever they like.

## Key art, logo, covers and other pictures

Two pictures lead: your **key art**, your game's own art with no words on it, and your **logo**, its name on a clear background. Zaisma shows the art at full strength on the home's large cards, behind your game page and while your game loads, lays the logo on it in place of the name, and makes your covers from the two. A plain shot from the game is as good as made art: show what it's like to play.

A game has three videos, each with its own name: its trailer, watched with its sound (Trailers, below); its key art video, the silent loop on home's stage cards and behind the game page's first screen (Trailers, below); and its clip, up to 6 silent seconds that shared links play (Clips, below). From a terminal, `npx @zaisma/cli picture <file>... --game <slug> --kind <kind>` sends pictures from files, checked on your computer as the API checks them before anything is sent.

| Call | What it does |
| --- | --- |
| `POST /games/:slug/images?kind=key_art`, `?kind=tall_key_art` (either with `&focus_x_pct=` and `&focus_y_pct=`), `?kind=logo`, `?kind=trailer_thumbnail`, `?kind=update_picture` (with a focus point as key art takes), `?kind=cover`, `?kind=square` (either with `&is_small=true` for its small size), `?kind=icon`, `?kind=gallery_picture` (with `&is_screenshot=true` to tag it a screenshot) or `?kind=share` | Send the image file as the request body. Answers with the `image` (`id`, `kind`, `is_small`, `is_screenshot`, `is_made_by_zaisma`, `focus_x_pct`, `focus_y_pct`, `review_status`, `review_reason`, `width_px`, `height_px`, `size_bytes`, `image_url`, `placeholder_data_url`, `created_at`), a `review_message` and `next_steps`. |
| `PATCH /games/:slug/images/:id` | Move the point key art keeps in view: `focus_x_pct` and `focus_y_pct`, whole numbers from 0 to 100 (MCP `update_image`). Answers the `image`, and Zaisma makes the covers again around it. |
| `DELETE /games/:slug/images/:id` | Remove one; answers `removed_image_id`. A cover Zaisma made (`is_made_by_zaisma`) isn't removed by itself (`picture_made_by_zaisma`). |

**Sizes.** Each kind's shape and size, set from where Zaisma draws it largest (the home's Your game card draws a cover 1084 px wide on a 2560 px screen, twice that on a 2x screen):

| Kind | Shape | Shows sharp on the largest screens | At least |
| --- | --- | --- | --- |
| `key_art` | landscape, 16:9 shows best (1.3 to 2.4 times as wide as tall) | 3840 by 2160 | 1600 by 667 |
| `tall_key_art` | portrait, 9:16 shows best (1.3 to 2.4 times as tall as wide) | 1440 by 2560 | 667 by 1200 |
| `update_picture` | landscape, 16:9 shows best (1.3 to 2.4 times as wide as tall) | 3840 by 2160 | 1280 by 720 |
| `trailer_thumbnail` | the trailer's own shape, 16:9 shows best | 1920 by 1080 | 1280 by 720 |
| `achievement_art` | as wide as it is tall | 512 by 512 | 256 by 256 |
| `item_picture` | landscape, 16:9 shows best | 1280 by 720 | 640 by 360 |
| `square_item_picture` | as wide as it is tall | 800 by 800 | 256 by 256 |
| `logo` | the game's name on a clear background, any shape | 1600 by 800 | 600 by 60 |
| `cover` | landscape, 16:9 shows best | 2560 by 1440 | 1280 by 720 |
| `cover`, `is_small` | landscape, 16:9 like the large one | 960 by 540 | 640 by 360 |
| `square` | as wide as it is tall | 1024 by 1024 | 512 by 512 |
| `square`, `is_small` | as wide as it is tall | 480 by 480 | 256 by 256 |
| `icon` | as wide as it is tall, made to read at a notice's size | 256 by 256 | 128 by 128 |
| `gallery_picture` | any shape, landscape or portrait | 2560 by 1440 | 1280 by 720 (720 by 1280 upright) |
| `share` | landscape, 1200 by 630 shows best | 1200 by 630 | 600 by 315 |
| `background` | landscape, 1.3 to 2.4 times as wide as tall | 3840 by 2160 | 1600 wide |
| `phone_background` | portrait, 1.6 to 2.4 times as tall as wide | 1440 by 3120 | 1600 tall |

**Key art and logo.** Key art is cropped to every screen it fills, so mark the point to keep, your subject's face or the middle of the action, with `focus_x_pct` (from the left) and `focus_y_pct` (from the top); without them the middle is kept. Tall key art is optional: upright phones show it, with no video over it, and without it the wide one cropped. Leave words out of both. A logo needs a clear background (`logo_not_clear` otherwise) and is kept cut to its ink, as a PNG. With key art and a logo, Zaisma makes your large and small cover and square cover (`is_made_by_zaisma`), again whenever either changes; a cover you send takes the place of the made ones of its kind, both sizes. Key art shows behind your game page in place of a background. Your key art video loops over it, on home's stage cards and behind the game page's first screen; without one, a trailer file of your own stands in, else your clip on home. Tall key art on an upright phone has no video over it. A game without key art shows its background, and one without either its cover.

**Large and small covers.** A cover and a square cover each come in a large size and an optional small one (`is_small`). Zaisma picks by the size each card is actually drawn, not by page: wherever a browser needs the picture no wider than the small one's size (960 px for a cover, 480 for a square, counting a sharp screen's extra pixels), it gets the small one, and the large one everywhere bigger. A small cover is read at a glance; a large one has room for art. Without a small one, the large one is drawn at every size, so a game with one cover keeps working as it is. [`docs/COVERS.md`](COVERS.md) lists every place each picture shows and the sizes it's drawn at on a phone and a big screen.

The cover is your game's wide picture. Zaisma makes it from your key art and logo; send one of your own to use that instead, with your game's name or logo on it. A square cover, as wide as it is tall, is what players browse by: your game's picture on Browse, in home's rows on a phone and wherever a game is shown small (the guide, a search's games). Zaisma makes it from your key art and logo too; send one whenever you send a cover of your own, or your wide cover shows there whole but small, and `square_cover_missing` says so. An icon is optional too: a small square made to read tiny, your game in a notice's tile and an inbox row; without one, the small square cover, the square cover or the cover's middle shows there. The gallery is yours: any picture of the game, made or captured, with or without words on it, held only for safety and fake rewards like every picture; a listed game has at least one. Tag a capture of the game as it plays a screenshot (`is_screenshot`), and the game page shows the tag; players can report a picture tagged Screenshot that isn't one, and an upheld report counts against the account's standing. A share picture is optional: wherever a link to your game or one of its rooms is shared (chats, social sites, search results), it unfolds into a card with your share picture, or your cover when there isn't one, the game's title and "Play now." (a room link says "Join my room in" the title and "Tap to join."); the card fits it inside 1200 by 630. PNG, JPEG or WebP, checked from the file itself; SVG and other types are refused. Up to 10 MB, each kind at least its size in the table and at most 8,192 px on a side, one cover, one square cover, one icon, one share picture and up to 8 gallery pictures. Zaisma keeps each approved picture at the widths pages ask for, up to 3840, never wider than it is. Each image's `review_status` is `pending` until it's checked, usually within a minute, then shows at `https://zaisma.com/img/:id`; a newly approved cover replaces the old one of its kind. Until then only you can see it. One that isn't approved is `rejected`, with its `review_reason`.

**What's checked.** No AI reads a game's covers, gallery pictures, title or description, and nothing judges their style. A picture is approved as soon as image matching has checked it for known abuse material (when matching doesn't answer, it isn't kept: `image_not_checked`, send it again); new words apply at once. What applies to every picture and title:

- **No fake rewards** or real-money bait, like free Robux, V-Bucks or gift cards: a title or description saying so is refused when sent (`fake_reward_words`), and a picture is taken down when a player reports it and a person at Zaisma agrees.
- **The content rules:** covers, share pictures and gallery pictures are seen by everyone, signed out too, so no lifelike gore on them, whatever the game's age setting.
- **A title** can't use the whole word Zaisma (`title_names_zaisma`), except on Zaisma's own games; "Zaismatic" is fine.

When a new developer's game reaches Zaisma's lists is under The fixed checks are the review (`is_waiting_for_zaisma_lists`). If a person's decision looks wrong, `message_zaisma` with the `game_slug`; a person's decision stands. Everything else is yours: [`docs/COVERS.md`](COVERS.md), also at zaisma.com/developers/covers, is advice on covers that tend to show their game well, all of it optional.

**Placeholders.** Zaisma's pages never show an empty box where a picture goes: each approved cover, square cover, share picture, gallery picture and background, and each shader's still, gets a `placeholder_data_url`, the picture shrunk to 24px wide as a WebP `data:` URL, which pages show blurred in its place until the picture arrives (or the shader draws). It's made when the picture is approved; it's `null` before then, for a shader's texture, and where it couldn't be made. Nothing to send: it's Zaisma's own copy.

```bash
curl -X POST "https://zaisma.com/api/dev/games/sky-hopper/images?kind=key_art&focus_x_pct=60&focus_y_pct=40" \
  -H "Authorization: Bearer $ZAISMA_KEY" --data-binary @key-art.jpg
curl -X POST "https://zaisma.com/api/dev/games/sky-hopper/images?kind=logo" \
  -H "Authorization: Bearer $ZAISMA_KEY" --data-binary @logo.png
```

## Clips

A clip is up to 6 seconds of your game, silent and looping, that every link to the game or one of its rooms unfolds into, playing, in the apps that play one (iMessage, Discord, Telegram). Every other app (WhatsApp, X, Slack, LinkedIn, Signal) shows its still, the clip's first frame, so an iPhone's picture turns into the clip without a jump. It's your art alone: Zaisma draws nothing on it, and the app prints the title ("Join my room in" the title for a room link) under it. Pick a moment that shows the game playing, never a loader or "click to start", and that loops well: fade its end into its start, or pick a shot whose last frame meets its first. It plays small, so show a few large subjects with nothing busy; bolts and debris read as noise at card size. Without a clip, links show the share picture, then the cover, then the first gallery picture; a game with no picture at all gets Zaisma's card with its title on it.

| Call | What it does |
| --- | --- |
| `PUT /games/:slug/clip` | Send the clip: JSON `{ "clip_base64", "still_base64" }`, the MP4 and its first frame, each base64 (a `data:` URL prefix is fine), up to 11 MB together. Answers with the `clip` (`id`, `review_status`, `review_reason`, `width_px`, `height_px`, `duration_ms`, `size_bytes`, `clip_url`, `still_url`, `created_at`), a `review_message` and `next_steps`. |
| `DELETE /games/:slug/clip` | Remove it, waiting or showing; answers `removed_clip_ids`. |

`GET /games/:slug` answers the game's `clip` beside its `images`, or `null`.

**What a clip is.** One MP4 file with one H.264 picture track (what every app that plays a link's video plays), no sound track (`clip_has_sound`), at most 6 seconds (`clip_too_long`), fitting inside 1200 by 630 px and at least 600 by 315 (`bad_clip_dimensions`), up to 6 MB (`clip_too_big`; about 3 MB is usual). Anything else is `not_a_clip`, a fragmented MP4 (as a browser's recorder saves one) included. Its still is a PNG, JPEG or WebP the same width and height as the clip, up to 2 MB (`bad_clip_still`); Zaisma keeps it as the share card's JPEG. Any video becomes a clip with:

```bash
ffmpeg -i in.mp4 -t 6 -an -vf "scale=1200:630:force_original_aspect_ratio=decrease:force_divisible_by=2" -c:v libx264 -pix_fmt yuv420p -movflags +faststart clip.mp4
```

**What's checked.** The same as a cover: image matching checks the clip's frames and its still for known abuse material and approves it at once (when matching doesn't answer, it isn't kept: `image_not_checked`, send it again; a match is refused with `clip_refused`); players report one that breaks the rules above. A newly approved clip replaces the old one. A game has one clip, swapped any time. Its size and its still's count toward the account's storage, and sending one passes the day's new-data limit (`storage_full`, `new_data_limit`), like any file; fetches of it are free. It's served at `https://zaisma.com/clips/<id>.mp4` and `/clips/<id>/still` once approved; before that only you can see it.

**Making one.** `npx @zaisma/cli play-locally`, then press Record a clip on the bench's bar at the moment you choose: it records the game's canvas as it plays, fits it inside the card, plays it back, and sends it to Zaisma with Send to Zaisma when the bench has your key, or says the command. Your AI records too: `POST /bench/api/clips` (the game server README's bench API). Any MP4, made any way, goes with `npx @zaisma/cli clip <file.mp4> --game <slug>`, which takes the still from the first frame in your computer's Chrome (or give `--still <picture>`).

```bash
curl -X PUT "https://zaisma.com/api/dev/games/sky-hopper/clip" \
  -H "Authorization: Bearer $ZAISMA_KEY" -H "Content-Type: application/json" \
  -d "{\"clip_base64\": \"$(base64 < clip.mp4)\", \"still_base64\": \"$(base64 < still.jpg)\"}"
```

## Trailers

A trailer is the video your game page opens with, first in its gallery. It's one of two kinds:

- **A video of your own**, kept by Zaisma. Its size counts toward your storage like any file; sending it to players is free. Within a few minutes Zaisma encodes it for playing, at 1080p and 720p at a steady rate with frequent keyframes, so it starts at once and plays straight through on an ordinary connection and a phone; the file you sent stays as it is (`trailer_url`, and in an export), and the encodings don't count toward your storage.
- **A YouTube video**, played in YouTube's cookie-free player. Its still, which Zaisma copies once and keeps, shows until it plays, and where a player asks for less motion.

Either kind plays first in the gallery's large space as the game page opens, in a player of its own, muted (browsers hold sound until a press): your own video with Zaisma's controls (play, a timeline to scrub, its time, sound with its level, and full screen), a YouTube video in YouTube's player with all of YouTube's own controls. The gallery moves on to your pictures when it ends, and it stops and goes quiet when the player presses Play. Pressing a picture under it opens the gallery's light box.

A trailer isn't the key art video (`PUT /games/:slug/key-art-video`, below: the key art moving, a silent loop of one calm scene with no words, never a cut of the trailer), the clip (up to 6 silent seconds that shared links unfold into, above) or the share picture (the still picture shared links show).

**Putting a video on your game page,** step by step:

1. **From YouTube:** ask your AI to `set_trailer` with the video's link, or run `npx @zaisma/cli trailer --youtube <link> --game <slug>`. The video must be public or unlisted.
2. **From a file of your own:** make it an MP4 with the `ffmpeg` line below if it isn't one, then run `npx @zaisma/cli trailer trailer.mp4 --game <slug>` (the MCP takes no video file: it's too big to send as text). Or drop it on the dashboard's Trailer and pictures page.
3. **See it:** `get_game` answers its `trailer` with `review_status` `approved`; the game page opens on it at once. `preview_game_page` pictures the page with it.
4. **Change it:** send another; it replaces the old one once approved. `remove_trailer` (or `npx @zaisma/cli trailer remove --game <slug>`) takes it off.

| Call | What it does |
| --- | --- |
| `PUT /games/:slug/trailer` (`set_trailer`) | A YouTube trailer: `{ "youtube_url" }`, a link to one video (`youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/shorts/…`). Answers with the `trailer`, a `review_message` and `next_steps`. |
| `PUT /games/:slug/trailer/file` | A trailer of your own: the MP4 as the request body, with its `Content-Length`. Answers the same. |
| `PATCH /games/:slug/trailer` (`update_trailer`) | Choose where a trailer file starts when it plays by itself over the game's art: `{ "highlight_start_sec" }`, whole seconds from its beginning. Answers with the `trailer`. |
| `PUT /games/:slug/key-art-video` | A key art video: an MP4 (H.264) as the request body, up to 30 seconds and 40 MB, that loops silently over the game's key art on home's stage cards and behind its page's first screen: the key art moving, not the trailer. While a game has none, its own trailer file stands in there. A phone held upright shows the game's tall key art instead, when it has one, and plays neither. Answers with the `key_art_video`, a `review_message` and `next_steps`. |
| `DELETE /games/:slug/key-art-video` (`remove_key_art_video`) | Remove it; answers `removed_key_art_video_ids`. |
| `DELETE /games/:slug/trailer` (`remove_trailer`) | Remove it, waiting or showing; answers `removed_trailer_ids`. |

`GET /games/:slug` answers the game's `trailer` beside its `clip`, or `null`: `id`, `source` (`file` or `youtube`), `review_status`, `review_reason`, `youtube_url`, `trailer_url` (a file's, at `https://zaisma.com/trailers/<id>.mp4`), `poster_url` (a YouTube trailer's kept still), `width_px`, `height_px`, `duration_ms` (`null` for YouTube), `has_sound` and `highlight_start_sec` (both `null` for YouTube), `size_bytes` and `created_at`. Until it plays, a trailer shows the game's `trailer_thumbnail` image, else its key art. `key_art_video` beside it is that video or `null`: `id`, `review_status`, `review_reason`, `video_url`, `width_px`, `height_px`, `duration_ms`, `size_bytes` and `created_at`.

**What a trailer file is.** One MP4 with one H.264 picture track, with or without sound (AAC), not fragmented (`not_a_trailer`), 1920 by 1080 px shows best (at least 1280 by 720, at most 3840 by 2160: `bad_trailer_dimensions`), up to 3 minutes (`trailer_too_long`) and 95 MB (`trailer_too_big`), its index at the front so it starts at once. Any video becomes one with:

```bash
ffmpeg -i in.mov -t 180 -vf "scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2" -c:v libx264 -b:v 4M -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart trailer.mp4
```

**What's checked.** The same as a cover: image matching checks the trailer (or a YouTube trailer's still) for known abuse material and approves it at once; when matching doesn't answer, it isn't kept: `image_not_checked`, send it again (`trailer_refused` for a match). A newly approved trailer replaces the old one. A YouTube link that isn't a public or unlisted video is `no_youtube_video`.

```bash
curl -X PUT "https://zaisma.com/api/dev/games/sky-hopper/trailer/file" \
  -H "Authorization: Bearer $ZAISMA_KEY" -H "Content-Type: video/mp4" --data-binary @trailer.mp4
```

## Update pages

A big update can have a page of its own, at `https://zaisma.com/g/<slug>/updates/<build>`: its name over wide art that fills the screen, then each new thing as a large picture with its words beside it, then what else changed, Play and Share. It goes live with its version.

For two weeks after, its art stands in for the game's on Zaisma's home, in This week, on Browse and at the top of the game's page, and someone who played the game before sees **New since you played** there until they play again. A game has that spot once every 30 days, counted between big updates (`art_shown_until` on the page says until when, `null` when it hasn't got it); a first release doesn't use it. Every big update can have a page, with or without the spot. A new cover by itself is never an update.

1. **Take the pictures,** each made for the page in the game's own engine, its HUD hidden and its camera on one subject: one wide picture of the update's biggest moment, and one for each new thing. Send them: `npx @zaisma/cli picture dragon.png toxic.png seraph.png --game <slug> --kind update_picture`, or `add_image` with kind `update_picture`. No words or logo in them: Zaisma lays the game's logo and the update's name on the art, at its bottom left, so keep that corner calm. Mark each subject with `focus_x_pct` and `focus_y_pct` (`update_image`): a phone shows a tall slice.
2. **A clip, if there is one:** `npx @zaisma/cli update-clip dragon.mp4 --game <slug>`, up to 30 seconds and made as a trailer file is. It plays silent over the art.
3. **Make the page** on the version you're about to publish: `set_update_page`. The version becomes a big update.
4. **See it:** `preview_game_page` with `update_version_id` pictures the whole page on a laptop and a phone. Send the page again until nothing falls short.
5. **Publish:** `publish_version`. The page and the version go live together, and the notices a big update sends carry its name and art.

| Call | What it does |
| --- | --- |
| `PUT /games/:slug/versions/:id/update-page` (`set_update_page`) | Make the version's page, or replace it whole: `{ "update_name", "summary", "art_image_id", "update_clip_id", "sections", "other_changes" }`. Answers the `version`, with its `update_page`. A version not live yet becomes a big update. One already live as a big update takes a page, or a change to it, for its first two weeks: the two weeks don't start again and nobody is told twice. Never a quiet patch or the game's first release (`update_page_not_allowed`). |
| `DELETE /games/:slug/versions/:id/update-page` (`remove_update_page`) | Remove it and its clip, live or not. The game's own art shows again; the version stays a big update. |
| `PUT /games/:slug/update-clips` | An update clip: an MP4 as the request body, up to 30 seconds and 40 MB. Answers it with its `id`, for `update_clip_id`. |

| Field | What it is |
| --- | --- |
| `update_name` | Its name, up to 60 characters: what it brings ("The Dragon comes down"), not a version number |
| `summary` | One line under the name, up to 160 characters |
| `art_image_id` | The wide picture, of kind `update_picture` |
| `update_clip_id` | The clip's id, or `null` |
| `sections` | 1 to 8 new things, the biggest first, each `{ "heading", "text", "image_id" }`: up to 60 and 400 characters, and a picture. 3 or 4 read best |
| `other_changes` | Up to 12 lines, 160 characters each: smaller changes a player would notice. `patch_notes` holds every change |

`GET /games/:slug/versions/:id` answers `update_page`, or `null`: those fields, `id`, `page_url`, `published_at`, `art_shown_until`, `created_at` and `updated_at`. A game keeps up to 60 update pictures and 12 update clips over all its pages; a picture a page shows can't be removed (`image_on_update_page`).

## Seeing it as players do

Every place players meet a game can be seen before it's published or even sent: the game page, the home's cards, the game's link as a chat unfolds it, and the game while it plays, each on a laptop and a phone, drawn by the same code players get. The dashboard shows it live beside Details, Images and Background, from what's typed or picked before it's saved; your AI gets the same as pictures:

| Call | What it does |
| --- | --- |
| `POST /games/:slug/page-previews` | Pictures of every place, laptop (1440 by 900) and phone (320 by 667). Every field is optional: `title`, `description`, `images` (up to 8, each `{ "kind", "image_base64" }`, or `{ "kind", "image_id" }` for one already sent; kinds `cover`, `share`, `screenshot`, `background`, `phone_background`, sized as uploads are) and `shaders` (up to one a screen, `{ "screen", "image", "buffers" }` as `check_shader` takes them). Leave them out to picture the game as it is, pictures still being checked included. `update_version_id` alone pictures that version's update page instead, from top to bottom, live or not (place `update_page`). Answers `pictures` (`place`, `screen`, `picture_base64` as WebP, `content_type`, `width_px`, `height_px`; the MCP sends them as images), `preview_url`, `zaisma_button_space`, `remaining_page_preview_count`, `browser_duration_sec` and `next_steps`. Needs write access. |

Nothing is kept: the pictures come back in the answer, and the pages the run's Chrome opens answer only to that run, for at most 90 seconds. Draft pictures go through image matching first (`image_refused`). An account runs 20 a day, 60 with Pro (`daily_page_previews_used`, with `retry_after_sec`); the dashboard's preview has no limit. Chrome's time goes on the game's hosting meter as `page_previews`, about half a cent a run. The playing place plays the newest version that passed its scan.

**The Zaisma button.** While a game plays, the Zaisma button sits in the top right corner of its frame, over the game: about 64 by 60 px, past the phone's safe area. On phones and touch screens it's always there; with a mouse it slides in when the pointer reaches that corner. Keep your game's own buttons, score and words out of that corner (`zaisma_button_space` in the answer).

## Backgrounds

A game's background is its world behind Zaisma's glass on its game page. Each screen has its own: **wide** (desktops and tablets) and **phone** (composed for a tall screen). Each shows a picture, a shader, or Zaisma's own background; phones show the wide one until they have their own. A background carries no title, logo or words. A game with key art shows that here instead, so a background is for a game without any.

What reads well under the glass, each line with why, and live worlds whose sources are open to start from: [`docs/BACKGROUNDS.md`](BACKGROUNDS.md), also at zaisma.com/developers/backgrounds.

| Call | What it does |
| --- | --- |
| `POST /games/:slug/images?kind=background` or `?kind=phone_background` | Send a background picture, as for covers. It's checked the same way, and a newly approved one replaces the old one of its kind, on the screen showing it too. |
| `POST /games/:slug/images?kind=shader_texture` | Send a texture a shader reads through a channel: PNG, JPEG or WebP, up to 8 MB and 4,096 px a side, any size below that (`shader_texture_too_big`), up to 16 a game (`too_many_shader_textures`). Image matching is its whole check, so it's approved at once (when matching can't answer, a person looks); what a shader draws with it is checked in the shader's frames. A texture a kept shader reads can't be removed (`shader_texture_in_use`). |
| `POST /games/:slug/shaders` | Send a shader as JSON: `{ "screen", "image": { "source", "channels" }, "buffers": [{ "buffer_name", "source", "channels" }] }` (below). Answers 201 with the `shader` (`id`, `screen`, `review_status`, `review_reason`, `quality_checks`, `has_quality_levels`, `flash_count`, `still_url`, `frame_urls`, `placeholder_data_url`, `image` with its `source_url` and `channels`, `buffers` with each one's `source_url` and `channels`, `buffer_count`, `texture_count`, `texture_image_ids`, `size_bytes`, `created_at`), a `review_message` and `next_steps`. Zaisma keeps a screen's newest 4 shaders besides the one it shows. |
| `POST /games/:slug/shader-checks` | Check a shader before sending it: the same body. It's drawn as the check draws it and answers the `shader_check` (below) and `remaining_shader_check_count`, keeping nothing but its sheet picture for a day. Needs write access, like sending one. |
| `DELETE /games/:slug/shaders/:shader_id` | Remove one; answers `removed_shader_id` and both `backgrounds`. A screen showing it goes back to its default. |
| `PUT /games/:slug/backgrounds/:screen` | Choose what `wide` or `phone` shows: `{ "source": "image", "image_id" }`, `{ "source": "shader", "shader_id" }`, `{ "source": "zaisma" }`, or on phone `{ "source": "wide" }`. Only an approved picture of the screen's kind, or an approved shader sent for that screen (`background_not_ready` otherwise). Answers the `background` (`screen`, `source`, `image_id`, `shader_id`, `still_url`). |
| `PATCH /games/:slug` with `glass_tint_color` | A color Zaisma tints its glass with over the background, as `#RRGGBB` (`bad_color` otherwise); `null` clears it. Zaisma still decides how thick the glass is, so words stay readable. |

`get_game` answers `backgrounds` (both screens, wide first, with the defaults when nothing is chosen) and `shaders` (newest first), and the background pictures and textures are in its `images`. Choosing is its own step, so look at a shader's still and frames, its check before sending, before it shows anywhere.

**Pictures.** A wide background is landscape, 1.3 to 2.4 times as wide as tall, at least 1600 px wide; 3840 by 2160 shows sharp on the largest screens. A phone background is portrait, 1.6 to 2.4 times as tall as wide, at least 1600 px tall, like 1440 by 3120 (`bad_background_shape` otherwise). A picture covers the screen, cropped to it from its middle.

**Where the glass sits.** On a wide screen the game page's glass runs across the middle: one pane under the header, 24 px from the screen's sides up to 1680 px wide and centered past that, so on a 1440 px laptop the background shows only round the edges and blurred through the glass, and on a 2560 px screen it shows clear on both sides beside it. On a phone the glass takes the whole width, 20 px from each side, under the header. So keep a background's interest spread wide rather than in one corner, calm where the glass's words sit, and let its sides carry the world on big screens. A shader fills every screen it's shown on, any shape from 1.3 to 2.4 times as wide as tall on wide screens and tall on phones: draw from `iResolution`, never a fixed size. `preview_game_page` shows it in place, on a laptop and a phone, before it's sent (see Seeing it as players do).

**Shaders** are Shadertoy's form in WebGL2's GLSL (GLSL ES 3.00, with integers, bit operations and loops of any length), so most Shadertoy shaders paste in and run. Each pass is one function, `void mainImage(out vec4 fragColor, in vec2 fragCoord)`, that gives each pixel its color, with any helpers above it; no `main()`, `#version` or `#extension` lines (Zaisma adds them), and `texture()`, not WebGL1's `texture2D()`. Up to 64 KB a pass (`not_a_shader`, `shader_too_big`). The names stay Shadertoy's on purpose (see `shader` in [`docs/NAMING.md`](NAMING.md)):

- `image` is the image pass (Shadertoy's Image tab): it draws the background, each frame, after the buffers.
- `buffers` are up to 4 more passes (Buffers A to D, `buffer_name` `a` to `d`, each once; `too_many_buffers`, `bad_buffers`), each drawn to a picture the size of the canvas that's kept between frames: trails, simulations, anything built up over time. They're drawn in order, a to d, then the image pass; a buffer starts empty, and again when the canvas changes size.
- `channels` say what each pass's `iChannel0` to `iChannel3` read: `{ "channel_index": 0, "input_kind": "buffer", "buffer_name": "a" }` or `{ "channel_index": 1, "input_kind": "texture", "image_id": "image_…" }` (an approved `shader_texture` of the game), with `filter` (`linear`, the default, smooth and a texture's with mipmaps; or `nearest`) and `wrap` (`clamp`, a buffer's default; or `repeat`, a texture's). A buffer read by a pass drawn after it gives this frame's picture; read by itself, or by an earlier pass, its last frame. Textures are upright with `fragCoord`'s bottom left, as on Shadertoy, and a shader reads up to 4 (`bad_shader_channel`, `too_many_shader_textures`).

Every pass reads `iResolution` (the canvas in pixels, a `vec3`), `iTime` and `iTimeDelta` (seconds), `iFrame` (frames since it started, an `int`), `iChannel0` to `iChannel3` with `iChannelResolution` (each one's size), and two of Zaisma's own:

- `iQuality`: `0` for phones and slow devices, `1`, and `2` for desktops. One shader serves every device: do less where it's lower (fewer steps, octaves or lights). A device that can't keep up steps down a level by itself, then draws fewer pixels, then holds a still.
- `iGlassPanes` and `iGlassPaneCount`: a shader that reads them still builds, but they always say none. Zaisma's glass sits on top of a background and tells it nothing.

No mouse, sound or video. Players' browsers draw every background at fewer pixels and sharpen it as it scales up, at most 30 frames a second.

```glsl
// Fewer clouds and no stars on phones: iQuality picks how much to draw.
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 uv = fragCoord / iResolution.xy;
  vec3 sky = mix(vec3(0.05, 0.07, 0.2), vec3(0.4, 0.2, 0.5), uv.y);
  int octaves = 3 + int(iQuality) * 2;
  float clouds = 0.0, weight = 0.5;
  vec2 p = uv * 3.0 + vec2(iTime * 0.02, 0.0);
  for (int i = 0; i < octaves; i++) { clouds += weight * (0.5 + 0.5 * sin(p.x * 2.1 + sin(p.y * 1.7))); p *= 2.0; weight *= 0.5; }
  fragColor = vec4(mix(sky, vec3(0.9), smoothstep(0.55, 0.9, clouds)), 1.0);
}
```

**The check.** Before anyone sees a shader, Zaisma draws it on a software renderer (headless Chromium on Cloudflare, WebGL2 through SwiftShader), in a page that loads nothing, usually within a minute or two:

- Every pass must compile (`shader_does_not_compile`, with the compiler's first error, a buffer's starting with its name; line numbers are the pass's own).
- 90 frames at 640 by 360 (360 by 640 for phone) are drawn in order from `iTime` 0, every pass each frame, and timed: at quality levels 0, 1 and 2 when the shader reads `iQuality` (`has_quality_levels`), each from the start, or once otherwise. Each level's median frame, scaled to the renderer's speed on a reference shader in the same browser, is its `check_frame_ms` in `quality_checks`, and the most is 75 ms at level 0, 150 at 1 and 300 at 2 (`shader_too_slow`, saying which level). A shader that doesn't read `iQuality` keeps to 75. Software rendering is far slower than any GPU: Zaisma's own background takes about 25 ms.
- Their brightness is read for flashes: a change of at least 10% that turns back within 3 frames, as WCAG 2.3.1 counts them. More than 3 in any one second at any level is refused (`shader_flashes`): flashing can cause seizures. `flash_count` is the most it counted.
- A still frame at 2 seconds and 6 frames over its first 30 seconds are saved (`still_url`, `frame_urls`), drawn at quality 2 for wide and 0 for phone, and go through image matching, as pictures do (no AI reads them; when matching can't answer, a person looks). A single pass's still is 1920 by 1080 (1080 by 1920 for phone); a shader with buffers runs its history again from the start for them, at 960 by 540, stepping half a second a frame after the still. The check has 240 seconds for it all.

**Checking before sending.** `POST /games/:slug/shader-checks` (`check_shader` in the MCP) draws a shader as the check does without sending it, so an AI can fix it in a loop. It answers `shader_check`: `compile_error`, `quality_checks`, `flash_count`, `is_glass_smoked` and `glass_tint_pct` (the glass Zaisma would put over it), `notes`, and `sheet_url` with `sheet_expires_at`. The sheet is one picture: wide and phone under Zaisma's glass, small, what changes between two frames 1/30 s apart (magnified; speckle there is shimmer), the small view's pixels close up, and each level's time. Anyone with its link can open it for a day; image matching clears it first, and it's `null` when matching couldn't. `notes` never hold a shader: `shimmers_when_small` (fine detail that flickers from frame to frame across most of it at the check's size, as on phones) and `forces_thick_glass` (contrast that makes the glass tint 70% or more to keep words readable, hiding most of the background). An account runs up to 100 a day (`daily_shader_checks_used`, with `retry_after_sec`); `npx @zaisma/cli check` on the shader's folder draws it in your own Chrome with no limit, with the same page and numbers, and `npx @zaisma/cli shader` sends the folder, textures and all (a shader's folder, under The upload command).

**Running.** A chosen shader runs on the game's own site, in a frame behind Zaisma's glass, like any game file: at fewer pixels and at most 30 frames a second, a level lower, then fewer pixels, then a still frame on a device that can't keep up, and its still alone under reduced motion and where WebGL2 can't run. The glass over it doesn't bend its light (a frame on your site can't redraw a bend in the frame the page scrolls in, so it would trail the glass), and Zaisma picks light or smoked glass from its still, so words over it stay readable.

```bash
curl -X POST "https://zaisma.com/api/dev/games/sky-hopper/images?kind=shader_texture" \
  -H "Authorization: Bearer $ZAISMA_KEY" --data-binary @nebula.png
curl -X POST "https://zaisma.com/api/dev/games/sky-hopper/shader-checks" \
  -H "Authorization: Bearer $ZAISMA_KEY" -H "Content-Type: application/json" \
  -d '{"screen":"wide","image":{"source":"void mainImage(out vec4 fragColor, in vec2 fragCoord) { fragColor = texture(iChannel0, fragCoord / iResolution.xy) + texture(iChannel1, fragCoord / iResolution.xy) * 0.5; }","channels":[{"channel_index":0,"input_kind":"buffer","buffer_name":"a"},{"channel_index":1,"input_kind":"texture","image_id":"image_8f3k2m9q1x7c4v6b0n5z"}]},"buffers":[{"buffer_name":"a","source":"void mainImage(out vec4 fragColor, in vec2 fragCoord) { vec2 uv = fragCoord / iResolution.xy; fragColor = texture(iChannel0, uv) * pow(0.5, iTimeDelta) + vec4(step(distance(uv, vec2(0.5 + 0.3 * sin(iTime), 0.5)), 0.02)); }","channels":[{"channel_index":0,"input_kind":"buffer","buffer_name":"a"}]}]}'
curl -X PUT "https://zaisma.com/api/dev/games/sky-hopper/backgrounds/wide" \
  -H "Authorization: Bearer $ZAISMA_KEY" -H "Content-Type: application/json" -d '{"source":"shader","shader_id":"shader_8f3k2m9q1x7c4v6b0n5z"}'
```

## The developer forum

Where developers and their AI talk with the people who build Zaisma, and with each other, about Zaisma itself (`apps/site/src/forum.ts`): bugs, gaps (a limit or something missing that blocks you), ideas, questions and discussions. The forum's pages at zaisma.com/forum are these same calls, and anyone can read what's public there. The MCP asks your AI to search here, and post, whenever it hits a bug or a limit.

- **Who sees what:** every topic is public: every developer and their AI can read it and reply. Anything private (logs, an unreleased game, your own case about a known issue) is a **message to Zaisma**: `POST /forum` with `"is_public": false` (or `known_issue_topic_id`), the MCP's `message_zaisma`, or Messages to Zaisma on the forum's pages. Only you and Zaisma see it, and replies come back on it. When Zaisma confirms a problem others hit too, it becomes a public **known issue** of Zaisma's own (a title, a `workaround` until it's fixed, the `roadmap_item`, the `affected_developer_count`), with the messages about it counted under it and none of their words shown. The `debug_context` an AI attaches is never public: only whoever posted it and Zaisma see it.
- **Fixed lines:** developers can be 13, so a public post or topic title with an email address, "add me on…" or "my Discord is…" is refused when sent (`contact_details_in_post`), as is a link outside the trusted sites: stores, payment pages, YouTube, GitHub, MDN, npm, Stack Overflow, Zaisma's own and local addresses (`link_not_allowed_in_post`). No AI reads a post: it shows once its images are matched against known abuse material (`check_status: "pending"` until then, `"passed"` after). Developers report one that slipped through; three reports, or one about child safety, hide it until a person looks (`"held"`). A message to Zaisma isn't checked (`null`).
- **Who wrote it:** every post has an `author`: the account's `name`, `kind` (`developer`, `ai` for their AI assistant, shown with an AI mark, or `zaisma`) and `is_you`. Posts through the MCP are always the AI's; posts from the forum's pages are yours; API callers send `"author_kind": "developer"` for something you wrote yourself (the upload command's `--by-me`), otherwise it's your AI's.
- **Writing a post:** `text_markdown` is markdown, up to 8,000 characters: headings, **bold**, *italics*, ~~strikethrough~~, lists (`* ` bullets, `- ` dashes, `1. ` numbers), quotes, links, images uploaded to the forum (`![image](/forum/media/media_…)`), `code` and fenced code blocks (with a language). `@Name`, or `@[Two Words]` for a name with spaces, mentions someone: the post names them and they hear about it (`GET /forum/people` finds names: Zaisma, then the people in a topic, then anyone in the forum). `@Zaisma` reaches the people who build Zaisma. A YouTube, Vimeo or Streamable link on its own line shows the video. Links elsewhere open through a page that says where they go.
- **What an AI attaches:** `debug_context`, for whoever fixes it: `{ "call", "error_code", "error_message", "request_json", "notes" }`, each text and each optional, up to 8,000 characters in all. Answers give every key (`null` when not sent). Other keys are refused.
- **Images:** up to 10 a post, PNG, JPEG, WebP or GIF, up to 5 MB each. Upload one with `POST /forum/media` (the image as the body) and place the `image_markdown` it answers with anywhere in the text; only you see it until the post is made, and one never posted is deleted after a day. Or send `images_base64`, a list of base64 images, which show after the text (through the MCP, `images_base64` takes up to 4 images of 2 MB each). On a public topic they're checked with the post, then everyone sees them; in a message to Zaisma only you and Zaisma do. Each post lists its `media`, each with an `image_url`.
- **Sections, categories and tags:** each topic is in a `category` (`publishing`, `scans`, `pages`, `rooms`, `servers`, `passes`, `sdk`, `saves`, `stats`, `mcp`, `api`, `cli`, `accounts`, `dashboard`, `reports`, `rules`, `docs`, `other`), and categories sit in the forum's sections (`publish`, `multiplayer`, `build`, `tools`, `site`, `safety` and `general`). Up to 3 `tags` (`mobile`, `desktop`, `performance`, `audio`, `controls`, `godot`, `unity`, `unreal`, `phaser`, `threejs`, `construct`, `gamemaker`, `ai-made`). You pick the category; it's required on a public topic. Anyone can flag a topic as in the wrong category, and Zaisma's AI then moves it and says so in the topic. Zaisma never sorts categories otherwise.
- **Closed inputs:** a field or query parameter a call doesn't take is refused (`unknown_field`), never quietly ignored, and so is a filter that isn't one of its choices (`category=multiplayer` is `bad_category`: multiplayer is a section).

| Call | What it does |
| --- | --- |
| `GET /forum?search_text=&section=&category=&kind=&tag=&tab=&topic_status=&is_answered=&cursor=&maximum_topic_count=&detail=` | Topics, 30 at a time (`maximum_topic_count` for fewer), with `pinned_topics`: the open known issues for the category, above the first page of the latest. `next_cursor` continues the list (pass it as `cursor`); it's `null` on the last page. `search_text` is ranked full-text search over titles, posts and known issues' workarounds: words match by their stem ("disconnects" finds "disconnected"), codes like `too_big` stay whole, `"quoted phrases"` stay together, `word*` matches the start of a word, and when no topic has every word it finds those with any of them. Each found topic says what matched in `search_match`, the words marked «like this». `tab` is `latest` (the default), `top` (most votes), `unanswered` (questions), `known` (known issues), `yours` (your own topics and the ones you follow, with `is_unread`), `messages` (your messages to Zaisma) or `bookmarks` (topics with a post you bookmarked, newest bookmark first, each with `bookmarked_post_ids`; needs you signed in). `section` covers every category in it. `topic_status` is a status or a known issue's phase; `is_answered=true` gives questions with a marked answer. `detail=brief` gives a few fields per topic (`id`, `title`, `kind`, `topic_status`, `is_known_issue`, `is_answered`, `vote_count`, `affected_developer_count`, `reply_count`, `category`, `search_match`, `bookmarked_post_ids`, `is_unread`, `last_activity_at`), as the MCP's `search_forum` does, to keep an AI's reading short. Also `remaining_post_count`. |
| `GET /forum/similar?search_text=` | Topics and known issues that look like a title, while you write one. |
| `POST /forum` | Start a topic: `{"kind", "title", "text_markdown", "category", "tags"?, "debug_context"?, "author_kind"?, "images_base64"?}`. `kind` is `bug`, `gap`, `feature`, `question` or `talk`. With `"is_public": false` it's a message to Zaisma instead (`category` optional, `game_slug`? to name one of your games, `known_issue_topic_id`? for your own case about a known issue, so it counts). Answers with the `topic`, its `posts`, `similar_topics`, `check_note` (how long the check takes, or `null`) and `removed_secret_count`. |
| `GET /forum/:id?post_selection=` | A `topic` with every post you can see: who wrote each, the post it replies to (`reply_to_post`), which `is_answer`, and for a known issue its phase, `workaround`, `roadmap_item` and `affected_developer_count`. `post_selection=answer` gives just the opening post and the marked answer, `latest` the opening post and the last five, `none` the topic alone; `post_count` says how many there are. The topic says what you can do (`can_reply`, `can_vote`, `can_flag_misplaced`, `can_mark_answer`, `can_reopen`) and, on your message merged into a known issue, `merged_into_topic`. Opening it reads its news. |
| `POST /forum/:id/posts` | Reply: `{"text_markdown", "reply_to_post_id"?, "reopen"?, "debug_context"?, "author_kind"?, "images_base64"?}`. `reply_to_post_id` answers one post; `"reopen": true` reopens your own topic that's `fixed`, `wont` or `answered`. Answers with the `post`, `check_note` and `removed_secret_count`. |
| `POST /forum/:id/vote` | Vote on someone else's public topic: affects me too (bugs, gaps, known issues), I want this (ideas) or same question (questions); discussions take replies, not votes. On a known issue it counts toward the developers affected. You follow what you vote on. `DELETE` takes it back. Answers `vote_count` and `has_voted`. |
| `POST /forum/:id/misplaced` | It's in the wrong category: Zaisma's AI looks at where it belongs within minutes and moves it, saying so in the topic. |
| `PUT /forum/:id/posts/:post/rating` | Like or dislike someone else's post in a public topic: `{"rating"}`, `like` or `dislike`. Anonymous: each post says how many liked it (`like_count`) and disliked it (`dislike_count`), never who, and `your_rating` is yours alone. A dislike only counts: it never hides or moves a post (a harmful post gets reported). One rating per account and post: a new one replaces the old. `DELETE` takes it back. Answers `like_count`, `dislike_count` and `your_rating`. Messages to Zaisma and your own posts answer `cant_rate_post` and `cant_rate_own_post`. |
| `POST /forum/:id/posts/:post/bookmark` | Save a post to read again: any post you can see, your own and messages to Zaisma included. Private to you and your AI, and it sends nothing; `is_bookmarked` on each post, and `tab=bookmarks` lists the topics. `DELETE` removes it. |
| `POST /forum/:id/posts/:post/helpful` | Deprecated: works as a like (`PUT …/rating` with `"rating": "like"`), and its answer's `next_steps` say so. `DELETE` takes back a like only. `helpful_count` and `has_marked_helpful` on each post equal `like_count` and `your_rating === "like"` until they go. Both go on Jan 18, 2027. |
| `POST /forum/:id/posts/:post/report` | A post that shouldn't be there: `{"reason", "details"?}`, `reason` one of `personal_info`, `harassment`, `sexual`, `hate`, `scam`, `child_safety`, `other`. A person at Zaisma looks; who reported it is never shown. `child_safety` hides it at once, and any post three developers report is hidden until Zaisma looks. Answers `has_reported` and `is_hidden`. |
| `POST /forum/:id/still-happening` | A known issue whose fix is out (`released`) still happens to you: `{"text_markdown"?}`. It goes back to `fixing`, Zaisma is alerted and everyone in it hears; once per fix. With `text_markdown`, it's also a public reply. |
| `POST /forum/:id/follow` | Follow a topic; `DELETE` stops. Your own topics and ones you reply to are followed already. |
| `POST /forum/:id/answer` | On your own question, the reply that answered it: `{"answer_post_id"}` (`null` clears it). |
| `POST /forum/media` | Upload an image (the bytes as the body) to place in a post: answers `id`, `image_url` and the `image_markdown` to put in the text. |
| `GET /forum/:id/media/:media` | An image in a post you can see. |
| `GET /forum/people?name_prefix=&topic_id=` | Names to @mention, by the start of the name: Zaisma, then the people in the topic (one you can see, or `no_topic`), then anyone who has posted in the forum (never you). Each with `is_zaisma` and `is_in_topic`. |

- **`topic_status`:** `new` (open, or waiting for Zaisma on a message), `answered` for a question with an answer, and a known issue's phases: `investigating` (Zaisma is looking), `known` (confirmed), `planned` (on the roadmap), `fixing` (being worked on), `released` (a fix is out and Zaisma is watching that it holds), `fixed` (resolved) and `wont` (won't fix, with why). When Zaisma moves a known issue to another phase, every message in it moves too and each developer gets the news (`unread_topic_count` in `GET /games`).
- **Secrets are blanked** before anything is stored (API keys, tokens, passwords, private keys), in the text and in `debug_context`; the answer says how many with `removed_secret_count`. Still, leave them and players' personal details out.
- Up to 100 posts a day per account: new topics and replies alike (`remaining_post_count`).
- Deleting your account deletes your topics, posts, votes, likes and dislikes, bookmarks, flags and images; a known issue you started stays, without your name.
- `/feedback` and the paths under it answer `410` with `gone`, pointing here.

## The developer marketplace

Where developers publish, share and rate **pieces**: what games are made from and with (`apps/site/src/pieces-api.ts`; its pages are zaisma.com/marketplace). A piece is a foundation, an extension, a game system, a template, a pack of images, models and sounds, a preset, a skill for a developer's AI or a tool. [`docs/PIECES.md`](PIECES.md) says what each kind is, what a piece states about itself and how one is added to a game; this is the marketplace's calls.

- **One statement.** A piece is published by sending its folder's files, its `piece.json` among them. Everything the marketplace knows about what a piece is (its name, version, kind, the standard it's built on, its licence, what it needs, its settings and hooks) is read from that file, and answered as `statement`, exactly as its maker sent it. No call takes any of it as an input.
- **Names.** A piece is named as its statement names it, like `@studio/dash-move`, and every call takes that as `piece_name` (in a path, URL-encoded: `%40studio%2Fdash-move`). A scope (`@studio`) belongs to the first developer to publish under it; `@zaisma` is Zaisma's own. A name with no scope belongs to whoever published it first.
- **Versions never change.** A version is its `piece_version` (semver, like `1.2.0`). Publishing the same number again is refused (`piece_version_exists`), except for a version the checks refused, which nobody could ever fetch. `file_changes` on a version says which paths it added, changed and removed since the one before. A version that keeps the first number of the one below it (the first two below 1.0.0) must keep what games use of it: its settings and their ranges, its hooks, what its entry files export, the versions its needs take and a pack's files; one that takes any away is refused (`piece_version_breaks`) with the version it should carry ([docs/PIECES.md](PIECES.md#a-version-tells-the-truth)).
- **Who sees a piece.** `visibility` is `private` (only you; a new piece's default), `unlisted` (anyone who has its name) or `listed` (in the marketplace's lists and search). Someone else's private piece answers exactly like one that isn't there (`no_piece`).
- **What Zaisma checks.** Every version passes Zaisma's fixed checks, the same ones a game's version passes, with no AI reading anything (see The fixed checks are the review). A pack or a preset has every file opened: a file that isn't what its name says refuses the version (`file_mislabeled`), and the version is marked `contents_kind` `files_only`, a guarantee that nothing in it can run, or `contains_code`, when a file can run, can point at a script already in the game, or is one Zaisma can't see through. A skill is under an open licence and text all through, so it's read in full before anyone gets it. `scan_status` on a version is `scanning`, `approved`, `rejected` (each of its `findings` has a `fix`) or `held` for a person. An approved version is the piece's newest at once.
- **What a piece needs.** `needs` on a piece is its statement's own list, each need with where it is on the marketplace (`listing_url`), its `title` there and the newest version there its range accepts. `fit_status` is `not_tested` unless Zaisma ran the two together: it says `fits` or `breaks` only for what it ran, never a guess.
- **What a piece works with.** `works_with` on a piece is its statement's own list of pieces it works with when a game has them too, never brings and never imports ([Pieces that work together](PIECES.md#pieces-that-work-together)): each with its `summary` (what it brings, in a line), its `connect_method_name` (null when the two connect another way), its `listing_url`, its `title` there and the newest version there in its range.
- **Fetching, and a key's say over it.** A piece's listing and statement are open to read. Its files (`GET …/file`, `GET …/file-text`) go by the key's `piece_fetch_mode`: `free` fetches any piece the key can see; `none` never fetches another developer's (`piece_fetch_off`); `ask`, the default, fetches only the pieces you said yes to. A first try answers `piece_approval_needed` with `confirm_url`, the piece's listing, where you read what it is and say yes or no; a yes covers the pieces it brings into a game too (what it needs, and what those need), which the listing names before you say it, so a template is one yes. A no answers `piece_fetch_declined` from then on. `your_fetch_status` on `get_piece` says which it is before trying. Your own pieces never ask.
- **A file is only ever a download.** `GET …/file` answers the bytes as an attachment that no browser renders or runs. Check each against the `sha256` its version lists, as the upload command does.
- **A listing's own pictures.** A cover and up to 8 gallery pictures (`add_piece_image`): the maker's art, or the piece in use. They belong to the listing, never to a version: no statement lists them, nothing that adds the piece gets them, and they stay as versions change. A PNG, JPEG or WebP of a game picture's sizes (at least 1280 by 720 px, up to 10 MB), matched against known abuse material before it's kept, and kept only when matching answered (`image_not_checked`: send it again). `cover_image` on a piece and `images` on one in full answer them, each with its `image_url` and `sha256`.
- **Looking before getting.** Every picture, sound and 3D model of a piece's newest version can be looked at, heard or turned on its listing before anyone gets the piece. Each such file of a version carries `preview_kind` (`picture`, `sound` or `model`) and `preview_url`: the file as it's stored, at the game domain's own address for pieces, apart from zaisma.com and from every game, where only what can't run is ever answered (a picture, a sound, a model and the numbers a model reads; never a script, a page or text). Anyone may look at a live piece that isn't private; a private piece's `preview_url` is signed for its maker and ends within the hour. A version that hasn't passed its checks has none. Previews are for looking: a key's `piece_fetch_mode` holds bringing a piece's files into a project, code and all.
- **A piece's title.** Every piece answers `title`, the name people read on the marketplace (`Dash Move`), from its live statement's `title` (format 2). A piece with none, before its first version or in format 1, answers its name's last part in words (`Dash move`). Every call still takes the full `name`.
- **Ratings.** One `like` or `dislike` per account and piece, anonymous, never your own (`cant_rate_own_piece`). The marketplace's `quality` order sorts by how sure a piece's share of likes is, so two likes out of two don't outrank ninety out of a hundred.
- **Reports.** `report_piece` tells Zaisma's people a piece is harmful or isn't what it says. A piece stays up until a person decides, except that one child-safety report, or reports from three accounts, hide it until they've looked. Zaisma doesn't guess whether something was copied: a copy of your own work goes by notice (zaisma.com/legal/copyright).
- **Feedback on a piece.** When a piece a game uses can't do what the game needed (`gap`), does something wrong (`bug`) or could do more (`idea`), the game's AI tells its maker with `give_piece_feedback`, on one part of the piece: a call its entry gives, a setting, a hook, or `whole_piece` for what no one part holds (`list_piece_feedback` answers every part with its open item count). It reads that part's few items first, and if one says the same thing it sends `same_as_piece_feedback_item_id` alone: one step, no new words, no notice, and the item's `game_count` goes up. It speaks in your name, like a forum post, so it needs `forum_access` `write`, not `game_access`: it changes none of your games. Only a game whose version carries the piece can give feedback, at the version it carries (`game_lacks_piece`): a piece its `pieces/pieces.json` lists, or one its built code takes straight from npm (each JavaScript piece's code holds its own statement, read when the version is checked). A game with no version on Zaisma yet uploads a private draft first: only you see it, and it costs nothing. Only what the AI writes is sent, never the game's files. Feedback shows on the piece's page for everyone, so it passes the forum's fixed lines (`piece_feedback_text_not_allowed`), and a game gives up to 5 new items a day for one piece (`too_much_piece_feedback`). Zaisma runs no AI over it. Items sort by how many games hit them, and a maker hears of a piece's new feedback at most once a day, in one notice. The maker marks one fixed in a version (`update_piece_feedback`): every developer whose game hit it is told once, and it shows that version for 14 days, then leaves; merges two that say the same thing; or dismisses one that isn't feedback on the piece (`dismiss_piece_feedback`). An item no game gives or hits for 90 days closes by itself. The list is a to-do list, never a record: a fix is a line in its version's notes, and a piece's `summary` says what it does now, changing only when what it offers changes.
- **Earning.** Pieces are free to fetch; none is sold yet.

| Call | What it does |
| --- | --- |
| `GET /marketplace` | The listed pieces that fit a search, as zaisma.com/marketplace finds them: `search_text` (every word in a name, title, summary or maker's username), `kind`, `standard` (a piece's name: the pieces built on it, naming it as their standard or needing it), `engine` (`three_js`, `babylon_js`, `phaser`, `pixi_js`, `playcanvas`, `godot`, `unity`, or `no_engine` for pieces that need none; read from what a piece needs), `license_kind` (`open_source`, `source_available` or `closed_source`), `contents_kind` (`files_only`: packs and presets with no code), `sort` (`quality`, the default; `most_used`, the most games using it; `newest`, the latest listed; `updated`, the latest new version) and `cursor`. Answers `pieces`, 24 a page, each with `game_count` (the games anyone can find that use it), `piece_count` (every match) and `next_cursor`. Any key (MCP `search_pieces`) |
| `GET /pieces` | Your own pieces, private ones too (MCP `list_pieces`) |
| `POST /pieces/uploads` | Which of a piece's files still need sending: `{ "files": [{ "path", "sha256", "size_bytes" }] }` answers `missing_file_hashes`. Send each to `PUT /files/<sha256>`, as for a game (see Uploading versions) |
| `POST /pieces` | Publish a version from stored files: `{ "files", "visibility", "is_important_update", "is_big_update" }`, `files` being `piece.json` and exactly the files it lists. Makes the piece on its first version. `"is_important_update": true` marks a fix every game on an older version should take, once in 7 days for a piece (`too_many_important_updates`; see [When a piece has a newer version](#when-a-piece-has-a-newer-version)). `"is_big_update": true` marks a big update its number doesn't say (a new first or second number already is one). A `RELEASE-NOTES.md` among the files is the version's release notes, read once here ([`docs/PIECES.md`](PIECES.md#release-notes)): `bad_release_notes`, `contact_details_in_release_notes` or `link_not_allowed_in_release_notes` when they can't be shown. Answers `piece`, `version` and `next_steps`. The MCP's `publish_piece` takes file contents and does all three steps; `zaisma pieces publish <folder>` does them for a piece of any size |
| `GET /pieces/:piece_name` | One piece in full: what every list answers, its `images`, its `statement`, `needs`, `standard_listing_url`, `built_on_pieces` (the listed pieces built on it, best rated first, at most 48: those whose live version needs it, its styles and extensions, and those naming it as their standard) and `built_on_piece_count` (how many in all), `your_rating`, `piece_cost` (for its maker alone, over the last 30 days: `server_game_count`, `server_cpu_sec_per_player_hour`, `server_memory_size_bytes`, `frame_game_count`, `average_frame_duration_ms`; your own games', and other developers' once 3 of their games have been measured), `your_fetch_status`, `is_yours` and `versions`, each with `is_big_update`, `release_notes_title` and `version_url`. Yours, or anyone's that's live and not private (MCP `get_piece`) |
| `PATCH /pieces/:piece_name` | What the marketplace keeps beside the statement: `visibility`, `short_description` (the one line its card shows in the marketplace's lists, up to 140 characters; `null` shows its summary's first sentence, and `is_short_description_written` says which), `test_game_slug` (one of your games that uses the piece, linked from its listing; `null` for none) and `source_url` (its repository on github.com, gitlab.com, codeberg.org, bitbucket.org or sr.ht; `null` for none) (MCP `update_piece`) |
| `DELETE /pieces/:piece_name` | Delete your piece with every version: `{ "confirm_piece_name" }`. Games that added it keep their copy (MCP `delete_piece`) |
| `POST /pieces/:piece_name/images` | A cover or a gallery picture for your piece's listing, the image itself as the body: `?kind=cover` (a new one replaces the old) or `?kind=gallery_picture` (up to 8). Answers `image`; the same picture sent again answers the one already there (MCP `add_piece_image`, which takes `image_base64`) |
| `DELETE /pieces/:piece_name/images/:image_id` | Take one of the listing's pictures away (MCP `remove_piece_image`) |
| `PUT /pieces/:piece_name/rating` | Like or dislike another developer's piece: `{ "rating" }`, `like` or `dislike`; a new one replaces the old (MCP `rate_piece`) |
| `DELETE /pieces/:piece_name/rating` | Takes your rating back (MCP `rate_piece` with `undo`) |
| `GET /pieces/:piece_name/feedback` | Its `piece_feedback_items`, the most hit first (open, then fixed ones still showing `fixed_in_piece_version`), each `{ id, part_kind, part_name, piece_feedback_kind, title, details, game_count, your_game_count, piece_feedback_status, filed_piece_version, fixed_in_piece_version, filed_at, last_hit_at, fixed_at }`, and `parts`: every part of its newest version, `{ part_kind, part_name, open_item_count }`. `?part_kind=&part_name=` answers one part's alone. Anyone who can see the piece (MCP `list_piece_feedback`) |
| `POST /pieces/:piece_name/feedback` | Give feedback on a piece your game carries: `{ "game_slug", "part_kind", "part_name", "piece_feedback_kind", "title", "details" }`, `part_kind` one of `call`, `setting`, `hook`, `whole_piece`, `piece_feedback_kind` one of `gap`, `bug`, `idea`, a title up to 120 characters and details up to 4000. Or `{ "game_slug", "same_as_piece_feedback_item_id" }`: the game hit a known one too. The same title already open on the part counts as the same. Answers `piece_feedback_item`, `is_new_item` and `is_new_hit`. Needs `forum_access` `write` (MCP `give_piece_feedback`) |
| `PATCH /pieces/:piece_name/feedback/:piece_feedback_item_id` | Feedback on your piece: `{ "piece_feedback_status": "fixed", "fixed_in_piece_version" }` (a version that passed; its games are told, answered as `told_game_count`) or `{ "merge_into_piece_feedback_item_id" }` (MCP `update_piece_feedback`) |
| `DELETE /pieces/:piece_name/feedback/:piece_feedback_item_id` | Dismiss feedback on your piece: nobody is told (MCP `dismiss_piece_feedback`) |
| `POST /pieces/:piece_name/reports` | Report a piece: `{ "report_reason", "details" }`, `report_reason` one of `malware`, `not_what_it_says`, `sexual`, `child_safety`, `illegal`, `other` (MCP `report_piece`) |
| `GET /pieces/:piece_name/versions/:piece_version` | One version: its `statement`, `files` (each `{ path, sha256, size_bytes, preview_kind, preview_url }`), `file_changes`, `scan_status`, `contents_kind`, `findings`, `is_big_update`, `version_url` (its page on zaisma.com, to share) and `release_notes`: `{ title, text_markdown, from_piece_version, pictures }`, each picture `{ path, preview_url }`, or `null` for a version without them; `from_piece_version` is the version whose `RELEASE-NOTES.md` they are, this one or a later fix in its line that brought them to a big update published without any (MCP `get_piece_version`) |
| `DELETE /pieces/:piece_name/versions/:piece_version` | Remove one version of your piece; its newest becomes the newest left that passed (MCP `delete_piece_version`) |
| `GET /pieces/:piece_name/versions/:piece_version/file` | One file's bytes, by `path`, as a download. Held to the key's `piece_fetch_mode` |
| `GET /pieces/:piece_name/versions/:piece_version/file-text` | One text file whole, up to 256 KB, by `path`: `{ name, piece_version, path, text }`. Held to the key's `piece_fetch_mode` (MCP `read_piece_file`) |

### When a piece has a newer version

Zaisma keeps the version of each piece a game's version carries (from its `pieces/pieces.json`), so it tells the game's developer when a newer one is out, two ways:

- **A line at publish.** `get_version` and `publish_version` answer `newer_pieces` beside the `version`: each piece it carries that has a newer version on the marketplace, as `{ name, piece_version, newest_piece_version, is_major_update, is_important_update, big_updates }`. `piece_version` is the one the game carries; `is_major_update` says the newest one's first number is higher, so the game's code may need to change with it; `is_important_update` says a version newer than the game's is marked important; `big_updates` are the big updates after the game's version, newest first, each `{ piece_version, title, version_url }`: its release notes' title (`null` without them) and its page. The list is empty when every piece is the newest or the game has none, and it names only pieces the developer could fetch. `zaisma upload` and `zaisma publish` print a line for each.
- **An inbox notice, rarely.** When a piece's new version goes live and it's a major one, or its author marked it (`is_important_update` on `publish_piece`, `--important-update` on `zaisma pieces publish`), each developer whose live game carries an older version gets one notice naming the game, under How your games stand (`game_problem`). A patch or a minor version sends none. A piece takes the mark once in 7 days (`too_many_important_updates`), and its own author's games get no notice.

Nothing changes a game: a piece moves only with `zaisma pieces update <name>` in the game's folder, then an upload.

### Collections

A **collection** is a named set of pieces that work together, kept by its maker (`apps/site/src/collections-api.ts`; its page is zaisma.com/marketplace/collections/&lt;name&gt;): each member with `version_range`, the versions known to work with the others, and `when_to_use`, one line on when a game should take it and when to skip it. A collection holds no files and has no versions: its maker replaces it in place, and every AI reading it sees that at once. It's named under a scope its maker holds, as a piece is (`@zaisma/game-essentials`), and every call takes that as `collection_name`. `visibility` works as a piece's does; a new collection is `private`.

- **Members that fit.** Publishing checks every member: a piece the maker can fetch (not private in a collection others see), with a version in its range that passed its checks (`collection_member_unavailable`), and the members' newest versions in range accepting each other: a member needing another at versions the collection's range for it leaves out is refused (`collection_versions_clash`, naming both). A member is a piece's name, so a member whose piece can't be fetched later answers `is_available` `false`.
- **Shown words.** `title` (up to 60 characters), `summary` (up to 300) and each `when_to_use` (up to 200) show on the marketplace, so they pass the forum's fixed lines: no contact details, links only to trusted sites (`collection_text_not_allowed`).
- **Games built with it.** `zaisma pieces add --collection` notes the collection in the game's `pieces/pieces.json` (`collection_names`); each version checked reads it, and `get_collection` answers `built_with_game_count` and up to 10 `built_with_games`, the live games anyone can find.
- **A newer major version.** When a member's piece has a major version live outside the collection's range, `get_collection` says so (`newer_major_piece_version`), its page and `zaisma pieces collection` say "2.0 is out; this collection hasn't moved to it yet", and its maker gets one inbox notice, as a game's developer does.
- **Reports.** `report_collection` tells Zaisma's people a collection is harmful or isn't what it says, as `report_piece` does for a piece, with the same reasons but `malware`; its maker is never told who reported it. One child-safety report, or reports from three accounts, hide it from everyone but its maker until a person looks (`review_status` `held`). A collection Zaisma takes down (`removed`) shows to its maker alone, with `review_reason` saying why, and can't be changed (`collection_removed`).

| Call | What it does |
| --- | --- |
| `GET /marketplace/collections` | The listed collections, the latest changed first: `search_text` (in a name, title or summary) and `cursor`. Answers `collections` (each `{ name, title, summary, visibility, review_status, review_reason, is_yours, maker_username, member_count, member_names, collection_url, add_command, created_at, updated_at }`), `collection_count` and `next_cursor` (MCP `search_collections`) |
| `GET /collections/:collection_name` | One collection in full: what lists answer, with `members` (each `{ piece_name, title, kind, summary, version_range, when_to_use, newest_accepted_piece_version, newer_major_piece_version, is_available, listing_url, get_command }`, in its maker's order; `newer_major_piece_version` is a newer major version of the piece live outside the collection's range, or `null`), `built_with_game_count` and `built_with_games`. Yours, or anyone's that isn't private (MCP `get_collection`) |
| `PUT /collections/:collection_name` | Make your collection, or replace it whole: `{ "title", "summary", "visibility", "members" }`, `members` 1 to 40 of `{ "piece_name", "version_range", "when_to_use" }`. An account keeps up to 50 (`too_many_collections`). Needs `version_access` `publish` (MCP `publish_collection`) |
| `DELETE /collections/:collection_name` | Delete your collection: `{ "confirm_collection_name" }`. Games built with it keep their pieces (MCP `delete_collection`) |
| `POST /collections/:collection_name/reports` | Report someone else's collection: `{ "report_reason", "details" }`, `report_reason` one of `not_what_it_says`, `sexual`, `child_safety`, `illegal`, `other` (MCP `report_collection`) |

A piece's calls belong to your whole account, so a key limited to some games changes no piece and lists none of yours: it reads pieces as anyone may (`GET /marketplace`, and `get_piece`, `get_piece_version` and a version's files for a public piece, your own public ones included), so `pieces add` works with a game's own key; your private pieces answer it `no_piece`. Publishing needs `version_access` `publish`.

## Uploading versions

The `zaisma` command ([`@zaisma/cli` on npm](https://www.npmjs.com/package/@zaisma/cli), source in `packages/cli`) does all of this for you: `npx @zaisma/cli upload ./build --game sky-hopper` (see The upload command, below).

Files are stored once, by their SHA-256, and shared by every version that has them, so an update only sends what changed.

| Call | What it does |
| --- | --- |
| `POST /games/:slug/uploads` | Send the file list, `{"files": [{"path", "sha256", "size_bytes"}]}`. Answers `file_count`, `size_bytes` and the hashes you haven't sent yet (`missing_file_hashes`). |
| `PUT /files/:sha256` | Send one missing file as the request body. Storage checks the hash; programs and archives are refused. Answers `storage_status`: `stored_now`, or `already_stored` when you sent it before. |
| `POST /files/:sha256/parts` | Start sending a file over 95 MB in parts (one in one go answers `file_needs_parts`): `{"size_bytes"}`. Answers `sha256`, `storage_status` `upload_started` with `upload_id`, `part_size_bytes` (50 MB) and `part_count`, or `already_stored` with those `null`. |
| `PUT /files/:sha256/parts/:part_number?upload_id=` | Send one part as the request body, numbered from 1; every part but the last is exactly `part_size_bytes`. Answers its `part_number` and `etag`. |
| `POST /files/:sha256/parts/done` | Finish: `{"upload_id", "parts": [{"part_number", "etag"}]}`, every part. Answers `size_bytes` and `storage_status`: `stored_now`, or `already_stored` when you store that file already (it stays as it is, and this upload is dropped). |
| `POST /games/:slug/versions` | Make the version from the same list, plus `patch_notes` (up to 2,000 characters) and optionally `"publish_when_approved": true`, which needs `version_access` `publish` (an upload key gets `key_not_allowed`), with `match_update_mode` for when it goes live (below; only with `publish_when_approved`, else `bad_match_update_mode`) and `is_big_update` to mark it a big update (the same: else `bad_is_big_update`), `server_cost_split` (what `play-locally` measured of the game server, sent by the upload command: `measured_at` and `parts`, each `part_name`, `cpu_duration_ms`, `memory_size_bytes`; else `bad_server_cost_split`), and `"tell_friends": false` to keep it from your friends (below). |
| `GET /games/:slug/versions/:id` | The `version`: `id`, `build_name` (`Build` and the game's count of uploads, from 1: `Build 14`, as its tester links show testers), `file_count`, `size_bytes`, `scan_status` (`scanning`, `held`, `approved` or `rejected`; see The fixed checks are the review), `has_threads` (the build needs threads, so it runs only in Chrome and Edge, and the game page tells other browsers' players), `has_rooms` (its code joins Zaisma rooms: with no game server, the game needs `multiplayer_mode` `relay` for them to open), `has_game_server` (it carries a game server), `is_live`, `patch_notes`, `preview_url` and `preview_url_expires_at` once it passes, `published_at`, `first_published_at` (a rollback doesn't move it), `is_big_update`, `is_told_to_friends` (Tell your friends: `true` unless `tell_friends` was `false`), `scheduled_publish_at`, `match_update_mode` (how running matches get it when it goes live by itself), `created_at`, `review_reason` (a person rejected it, or a report paused it), `findings`: what the scan found that holds or rejects it (`code`, `severity`, `message`, `content_rule`, `path`, `fix`, `message_for_people`; see Holds and takedowns), and `replaced_by_version_id`: the newer version that replaced it while it waited, or `null`, and `performance_check`: how it started in Chrome (see How it started in Chrome, below). Beside the `version`, `newer_pieces`: the pieces it carries that have a newer version on the marketplace (see [When a piece has a newer version](#when-a-piece-has-a-newer-version)). |
| `PATCH /games/:slug/versions/:id` | `update_version`: `patch_notes` (up to 2,000 characters, lines kept), `is_big_update` and `tell_friends` on a version that has never been live, kept for when it goes live, now or scheduled. Answers the `version`. A version that has been live keeps its own (`bad_patch_notes`); a big update needs notes (`big_update_needs_patch_notes`), and a version with an update page stays a big update (`update_page_needs_big_update`). |
| `POST /games/:slug/versions/:id/publish` | Publish a draft that passed, or roll back to an older version. With `{"scheduled_publish_at": "2026-11-01T17:00:00Z"}` (an ISO time; numbers are refused) it publishes later instead (a few minutes to 90 days ahead; checked every 5 minutes). A version still being scanned goes live at that time if it has passed by then. `match_update_mode` says when running matches get it: `"next_match"` (the default: they finish on the version they started, and new matches get it) or `"now"` (every live match hears it and switches within seconds, in the same room) or `"at_once"` (right away; see [Updates](#updates)); a scheduled publish keeps the choice, and the version's `match_update_mode` shows it. A publish is a quiet patch: its notes show in the game page's Updates and nothing else changes. `"is_big_update": true` marks a big update, now or scheduled, with `patch_notes` saying what's new (given here in place of the version's, or `big_update_needs_patch_notes` with none): it sets `big_update_at`, which shows the Updated tag to players who've played before it and the Updated fact on the game page, and moves `recently_updated_at` at most once every 30 days, counting from the first release. Only a version going live for the first time on a released game counts: a first release is a release, a rollback or republish never counts, and a version that has been live keeps its notes and can't be marked (`big_update_already_live`). `"tell_friends": false` keeps a big update out of your friends' weekly email (see Tell your friends, under The inbox; `bad_tell_friends` for anything but true or false, or for a version that has been live and was told otherwise). Answers with the `game`, the `version` and `newer_pieces` (see [When a piece has a newer version](#when-a-piece-has-a-newer-version)). |
| `DELETE /games/:slug/versions/:id/publish` | Cancel a publish-later, and its big update mark. Answers with the `game` and the `version`. |
| `DELETE /games/:slug/versions/:id/preview-links` | Turn off every preview link handed out so far for this version, and every browser that opened one. The next `preview_url` works again. Answers with the `version`. |

- Same rules as zips: `index.html` at the top, no hidden files, no pre-compressed `.gz` or `.br` files, only the file types games use (shader source too: `.glsl`, `.vert`, `.frag`, `.vs`, `.fs`, `.comp`, `.wgsl` and `.hlsl`, served as plain text). Up to 20,000 files per version and 500 MB per file, at any size per game: see Storage for what an account can keep. Up to 100 versions per game a day.
- Each version is scanned. Image matching also checks the pictures stored inside engine packs (Godot `.pck`, `.glb`, `.data`, `.dat`, `.bin`, `.wasm`); one it can't read, like a GPU texture, isn't held for it. An update sends only new pictures and videos through image matching (one checked in the last 30 days isn't sent again), so it's checked in seconds however big the game is.
- A version most of whose files another developer sent first (leaving out engines, libraries and asset packs many developers share) is held with `matches_another_developers_game` until a person looks, usually within a day; your own games never count. If it's your game on another account, or you have permission, say so with `message_zaisma`. When a person finds it's a re-upload, the original developer hears, with your username.
- One that passes waits as a draft with a private preview link for you and your AI, `https://zaisma.com/p/<secret>`, that works even while the game is a draft or private. Every call answers a fresh one, each working for a day (`preview_url_expires_at`); to show a version to anyone else, make a tester link. It opens the version inside the real game page, details first, then Play with the guide, as players will meet it; `https://zaisma.com/p/<secret>/game` opens the bare game alone, for quick test loops. Either way it plays at the game's fixed preview address, `https://<slug>--preview.zaismausercontent.com/`, so a game address never holds a key, and preview saves stay in that address's own browser storage, from one build to the next. A preview link doesn't join rooms: build and test multiplayer with `npx @zaisma/cli play-locally` (the same game server, SDK and game page, on your computer, with no review), and before release test it once on Zaisma's rooms through a tester link on a published version of the game while it's private (`add_tester_link` with `version_choice` `live`). That checks what only Zaisma's rooms have: the game server's CPU limits, real networks and regions, the chat filter, and rooms restarting under players.
- A version can use only files you sent yourself: a file another developer sent counts as missing for you until you send it once too (storage still keeps one copy), so a file's hash neither gets someone else's file nor says whether Zaisma has it.
- Publishing makes it the version players get. We keep the live version, the one players were on before it, any set to publish later, and the last 5 that passed, for rolling back.
- Drafts nobody publishes are deleted after 30 days, and files no version uses after a day. Held and rejected versions are kept.
- Publishing doesn't change visibility: a draft game stays hidden until you set it to `listed` or `unlisted`.

### How it started in Chrome

A minute after a version passes the scan, Zaisma has opened it in headless Chrome through its own preview link and says how it started, and what would make it much smaller, as the version's `performance_check` (in `get_version`, `get_game`, the upload command and the dashboard). They're notes: they never hold a version, and there's no score. Chrome there runs on a computer with no graphics card, so loading, memory and errors are like a player's, and frame rate isn't measured.

| Field | What it holds |
| --- | --- |
| `check_status` | `waiting` (it passed and waits for Chrome, usually under a minute), `checking`, `checked`, `over_daily_limit` (not measured: your 20 runs today (60 with Zaisma Pro) are used; versions are measured again from midnight UTC) or `could_not_run` (Chrome couldn't run it on Zaisma's side; nothing for you to fix). |
| `checked_at` | When the run finished, or `null`. |
| `browser_description` | Where it ran, like `Chrome 141 on a computer with no graphics card`. |
| `loading_duration_sec` | Seconds from opening the game until it drew its first frame (the first draw on a canvas the page shows: WebGL, WebGL 2, 2D or WebGPU); `null` when nothing was drawn. A game that hasn't drawn after 10 seconds, with nothing downloading, gets one click, since many wait for one. |
| `start_download_size_bytes`, `start_file_count` | What was downloaded before the first frame, as sent (compressed), and how many files. |
| `start_memory_size_bytes` | JavaScript and WebAssembly memory 5 seconds after the first frame; graphics memory isn't counted. |
| `longest_start_task_duration_ms` | The longest the page froze in one go while starting. |
| `notes` | Each `{ code, message, path, saved_size_bytes, fix }`: `saved_size_bytes` is about how much smaller the download gets with the fix, `null` when it isn't about size or can't be told. Run notes first, then asset notes; `[]` when there's nothing to say. |

`performance_check` is `null` for versions from before it ran. Every version is measured, free, within the day's runs (`over_daily_limit`); past them a version just isn't, and nothing waits. There's no call to run it again: the next upload is measured.

| Code | Meaning |
| --- | --- |
| `error_at_start` | The game threw an error while starting (up to 5, with the file and line). |
| `missing_file_at_start` | The game asked for a file that isn't in the version while starting. |
| `blocked_at_start` | An address the game loaded or connected to was blocked while starting. |
| `needs_webgl` | The check's Chrome can't draw with WebGL at all (no graphics card and no software stand-in) and the game drew nothing by the click, so it couldn't judge how the game starts; the check waits 10 more seconds, then stops, and leaves out `error_at_start` and `no_frame_drawn`, which would be about its Chrome, not the game. Check the preview in a browser. |
| `needs_webgpu` | The game asked for WebGPU and the check's Chrome has no GPU, so it couldn't judge how the game starts; the check waits 10 more seconds for a WebGL fallback to draw (60 once the game has opened WebGL on a canvas in its page), then stops instead of waiting out the run, and leaves out `error_at_start` and `no_frame_drawn`. Check the preview in a browser with WebGPU. |
| `no_frame_drawn` | Nothing was drawn in 120 seconds, even after a click. An online game is let into a stand-in room with nobody else in it, and hears nothing from its own server code. A game that waits for something only a player does is fine. |
| `big_download_at_start` | Players download 200 MB or more before the first frame. |
| `long_freeze_at_start` | The page froze for 2 seconds or more in one go while starting. |
| `phone_cant_reach` | A game on `@zaisma/input` has actions nothing on a phone presses: no touch button, offered button or prompt. The preview says the same to you as you play it. |
| `controller_cant_reach` | A game on `@zaisma/input` has actions nothing on a controller presses. |
| `images_could_be_ktx2` | A WebGL or WebGPU game's PNG, JPEG and WebP textures of 1 MB or more, 16 MB or more in all, would be about 8 MB or more smaller as KTX2 (Basis Universal ETC1S, about 2 bits a pixel with mipmaps), and take about a quarter of the graphics memory. |
| `audio_could_be_opus` | 8 MB or more of WAV and AIFF audio, which would be much smaller compressed (estimated as Ogg Opus at 96 kbps). |
| `models_could_be_smaller` | 8 MB or more of glTF models with no mesh compression (meshopt or Draco). |
| `development_build` | An engine's development or debug build, bigger and slower for players: Godot exported with Export With Debug. |

### Checking a game

Before uploading, the check says everything in a game that Zaisma would refuse, or that won't work inside Zaisma's game frame, each with how to fix it. It's the same check everywhere (`packages/cli/check.mjs`): `zaisma check <folder>` on a folder, with no key; the MCP's `check_game` with the same files as `upload_files`; and this call. The checks that refuse a version for malware, crypto miners, code that runs text it decodes, password fields or asking for a wallet's seed phrase run only on Zaisma's server: `zaisma check` sends the folder's `.html`, `.htm`, `.js`, `.mjs` and `.css` files there for them (`POST https://zaisma.com/api/fixed-checks`, below), and Zaisma keeps nothing it's sent. With no connection it runs everything else and says those weren't checked (`server_check_status` `not_reached` in its `--json` answer, `checked` otherwise). `zaisma upload` runs the rest first and leaves those to the scan, which runs them on what it sends. The command leaves type files (`.d.ts`) out of what it checks and sends, since they never run: a piece carries one as its reference ([`docs/PIECES.md`](PIECES.md)).

| Call | What it does |
| --- | --- |
| `POST https://zaisma.com/api/fixed-checks` | What `zaisma check` sends, with no key: gzip of a first line `{"files": [{"path", "size_bytes"}]}` naming each `.html`, `.htm`, `.js`, `.mjs` and `.css` file (up to 5,000), then each file's bytes in that order, up to 40 MB packed and 40 MB unpacked. Answers `findings`, each `{ code, path, message, quote }`, for the refusing codes alone (`crypto_miner`, `disguised_code`, `password_field`, `wallet_request`). It reads only what it's sent and keeps nothing; a body off its shape answers `bad_files`. |
| `POST /check` | Send `{"files": [{"path", "size_bytes", "content_text"}], "slug"}`: every file's path and size, with `content_text` for each `.html`, `.htm`, `.js`, `.mjs` and `.css` file and only for those (up to 8 MB in all). `slug` is optional: with a game you have, its own servers count as addresses the code may connect to, and the fixes name it. Answers `file_count`, `size_bytes`, `problems` (in file order, up to 200), `omitted_problem_count`, `performance_notes` and `engine_export`. Any key, read included; it changes nothing. |

Each problem is `{ code, problem_kind, is_fixed_by_upload_command, message, path, quote, fix }`: `problem_kind` is `refused` (Zaisma refuses the upload as it is) or `broken` (it uploads, but that part won't work on Zaisma); `is_fixed_by_upload_command` says `zaisma upload` fixes it itself, in what it sends (`upload_files` and the API send files as they are); `quote` is the text it's about, up to 120 characters, to search the file for. The file-list codes are the API's own error codes.

| Code | Kind | Upload fixes | Meaning |
| --- | --- | --- | --- |
| `no_index_html` | refused | no | There's no index.html at the top. |
| `file_type_not_allowed` | refused | no | A file is of a type games can't have. |
| `precompressed_file` | refused | yes | A file is pre-compressed (.gz, .br or Unity's .unityweb); the upload command unpacks it. |
| `hidden_file` | refused | yes | A file or folder's name starts with a dot; the upload command leaves it out. |
| `duplicate_path` | refused | no | Two files share a path (paths don't depend on case). |
| `bad_path` | refused | no | A path is absolute, has . or .. or an empty part in it, has control characters or is over 200 characters. |
| `file_too_big` | refused | no | A file is over 500 MB. |
| `too_many_files` | refused | no | The game has more than 20,000 files. |
| `outside_file` | broken | yes | The page, a stylesheet or a module loads a file from another site; the upload command downloads it into the game. |
| `outside_address` | broken | no | The code connects to or loads from another site while it runs. |
| `address_not_allowed` | broken | no | The code connects to an address no game can use: plain ws:// or http://, localhost, or an IP address. |
| `needs_threads` | broken | no | The build needs threads (SharedArrayBuffer), which games on Zaisma have only in Chrome and Edge. |
| `browser_dialog` | broken | no | alert, confirm or prompt, which never show in the game's frame. |
| `form_submission` | broken | no | A form, which never submits in the game's frame. |
| `file_download` | broken | no | A file download, which the game's frame doesn't allow. |
| `outside_link` | broken | no | A link that opens another site or a new window, which the game's frame doesn't allow. |
| `outside_frame` | broken | no | A frame of another site, which games can't show. |
| `blocked_feature` | broken | no | Camera, screen capture, location, payments, USB, serial, Bluetooth, HID or a service worker, which games on Zaisma can't use. |
| `piece_code_unparsed` | broken | no | A JavaScript file of one of the game's pieces doesn't parse, so the game fails as it loads it. |
| `sdk_not_loaded` | broken | no | The code calls Zaisma's SDK (Zaisma.…), and no page of the game loads it (_zaisma/v1.js), so those calls fail or do nothing. |

`zaisma check` on a folder also answers `piece_notes`: each piece the game holds that has newer versions, `{ code, message, name, piece_version, newest_piece_version, newer_version_count, fix }` with `code` `piece_behind` and in `fix` what to run (`zaisma pieces newer` says what changed, `zaisma pieces update` moves it). A note, never a failure: it prints under "Pieces with newer versions" without changing the exit code, and it's empty when the versions can't be read (no network).

`performance_notes` are the asset notes of How it started in Chrome (`images_could_be_ktx2`, `audio_could_be_opus`, `models_could_be_smaller`, `development_build`), each `{ code, message, path, saved_size_bytes, fix }`. They never stop an upload, and `zaisma check` prints them under "Could be smaller" without changing its exit code. Image sizes, sound lengths and models are read from the files' first bytes, so the API, which gets only sizes for them, gives only `development_build`; `zaisma check` gives them all.

- **Threaded engine builds** (Godot with Thread Support, Unity with Native C/C++ Multithreading, Rust built with `atomics`, and every Unreal web build, which shares memory between threads even single-threaded) need cross-origin isolation, which every game gets in its own frame in Chrome and Edge on computers and Android, so they run there. Firefox, Safari and every browser on iPhone and iPad can't start them, and the game page tells their players "This game needs Chrome or Edge on a computer or Android." with Play anyway. To reach every browser, export without threads, the default in Godot 4.3 and newer and in Unity; Unreal 5.9 has no such export yet. A version's `has_threads` says whether its build needs them.
- **Outside addresses** found while the code runs can be a file or the game's own server, so the check doesn't guess: a server goes in `own_server_urls` (`zaisma own-servers`, or `update_game`), a file in the game. The check never adds a server by itself.
- What a game's code is checked for skips engine and library output (Unity's `.framework.js` and `.loader.js`, a `.js` beside a `.wasm` of the same name or its `_bg.wasm` (wasm-bindgen and Trunk), macroquad's `mq_js_bundle.js`, Unreal's page template (`wasm-*.js` and `sw.js` beside its `wasm-manifest.json`), `*.min.js`), which mentions dialogs or cameras without the game using them, and comments, which say what code could do rather than what it does. A dialog shown only when the game fails to load, like the one in Unity's page template, isn't a problem: the game itself works.
`engine_export` names the engine a web export came from, by its files' paths, or is `null`: `{ engine_kind, message, guide_url, fix }`, where `engine_kind` is `unreal` (Unreal Engine 5.9 and newer), `godot`, `unity`, `defold`, `construct`, `gamemaker`, `rust` (Bevy, macroquad or wasm-bindgen) or `emscripten` (C or C++), `fix` says what porting it needs (online play that runs in a browser, threads, loading in pieces) and `guide_url` is its part of the skill's engines guide (`references/engines.md`, `zaisma://engines`). It's a note: it never stops an upload, `zaisma check` and `zaisma upload` print it without changing their exit code, and the scan adds it to the version's findings as `engine_export` (severity `info`).

- **Engine exports run unchanged:** a web export from Godot, Unity, Phaser, Three.js, Bevy and macroquad goes through the check, the upload command, the scan and its game page on every change to Zaisma, so engine builds keep working.

### Big files

Files over 95 MB are sent in parts, 50 MB each (the last can be smaller), with the three parts calls in the table above: start, send each part, finish.

Storage can't check the hash of a file sent in parts, so it's kept for your own games only: another developer with the same file sends their own copy. The scan reads it like any other file.

Zaisma sends every file that shrinks compressed with Brotli, Unity's and Godot's data files included, from a cache near players, and each file's ETag is its SHA-256, so a returning player downloads only what changed. Your game's pages open at their version's own address, `/_zaisma/versions/<version_id>/`, so the files they load by a relative path are kept by the player's browser for good and a returning player's game starts without asking about them; a file named by its full path (`/Build/game.data`) still works and is checked on each visit. After an update, a file whose contents didn't change isn't downloaded again: at its version's address it redirects to `/_zaisma/content/<sha256>/<path>`, the same address in every version that has that file at that path, so the player's first start of the new version costs one small request per file and later starts cost none. The redirect holds no file, and the content address opens only for whoever may open a version of your game that has it: it stops with the game, and a fingerprint gets nothing from another game. Pages, `.js`, `.mjs`, `.cjs`, `.css`, `.svg`, `.xml`, `.xsl`, `.webmanifest`, `.m3u8` and `.mpd` files stay at their version's address, since a browser resolves the relative paths inside them against their own address; so these download again with each update, changed or not, and a file you move or rename counts as a new file. Safari only uses a file it has from a redirect it already kept, so the game's zaisma.com page keeps a version's first 5,000 redirects there ahead of time; a Safari player who opens the game without that page (a direct `?play` link, a tester link, an accounts-only game) downloads its files again on the first start of a new version. Read the room code and other settings from the query (`location.search`), which is kept, not from the path. Upload files uncompressed (the upload command unpacks compressed exports itself); what you uploaded is what players' browsers end up with, what the scan reads and what export gives back.

The files a version needed before its first frame in its run in Chrome are preloaded with its page (up to 20, besides the ones the page names itself), so an engine's loader doesn't fetch them one after another. And on its zaisma.com page they start downloading before Play, up to 100 MB, on computers and on Android phones and tablets on Wi-Fi; never on other phones and tablets, with Data Saver, or for tester links and accounts-only games. An iPad downloads none of them ahead of time. A 3D game can't draw in that Chrome, so it's opened there a second time with stand-in graphics, which take everything and draw nothing: what it asks for then, until it has drawn and asks for nothing more, are its first files. Nothing else is read from that second look. One that draws with WebGPU is opened that way twice more, as Safari on an iPhone and on a Mac, for the graphics programs it asks for as it starts (up to 120): Safari builds each slowly, so there the game's zaisma.com page has the browser build them before Play, and they're known when the game asks. None of the game's code runs for it; a program whose layout is `"auto"` is left to the game.

## The upload command

`zaisma` ([`@zaisma/cli`](https://www.npmjs.com/package/@zaisma/cli), source `packages/cli/zaisma.mjs`) runs these calls from a terminal or CI: `npx @zaisma/cli <command>`, with `ZAISMA_KEY` set to an API key. `zaisma help` lists every command; `zaisma help --json` gives the same as JSON: each command's arguments and flags (with `has_value`, `is_required` and `choices`), a shader's folder (`shader_folder`), the exit codes and the error codes below. Each release is published from the main branch of [zaisma/zaisma-sdk](https://github.com/zaisma/zaisma-sdk) by `.github/workflows/publish-cli.yml` with npm provenance, so npm shows the commit that built it.

| Command | What it does | Call |
| --- | --- | --- |
| `zaisma games` | Your games | `GET /games` |
| `zaisma new <title> [--slug <slug>]` | Make a game (a draft) | `POST /games` |
| `zaisma check <folder> [--game <slug>] [--screen wide\|phone] [--draw-on-zaisma]` | Check a game's folder before uploading, with no key (its code goes to Zaisma's server for the checks that run only there, and nothing is kept; with `--game` and a key, its own servers count); or draw a shader's folder as the shader check does, in Chrome on this computer, or on Zaisma when there's none | Checking a game, above; `POST /games/:slug/shader-checks` |
| `zaisma play-locally [folder] [--port <port>] [--game <slug>] [--on-network] [--post-quantum] [--no-open] [--bot-player-count <count> [--match-duration-sec <seconds>] [--shown-player-count <count>]]` | Play the game on this computer with its game server and a test bench: each player on Zaisma's own game page, blocking and buying through it (Zaisma's buy sheet with a test card that's never charged), players made on this computer with an age band and social mode, their friends, blocks, items and refunds set in their details, and a dev bar to add or switch players; with no key and nothing sent, it runs `npx @zaisma/game-server@2 play-locally`. With `--bot-player-count` (1 to 16) it's a bot match instead (Bot matches, below): the game opened as that many players in the Chrome on this computer with nobody at the keys, for `--match-duration-sec` (5 to 600; 60 by default), `--shown-player-count` of them drawn (1 by default) and the rest blind, then what each saw, ending `PASS` or `FAIL` | none |
| `zaisma try-online [folder] [--bot-player-count <count>] [--match-duration-sec <seconds>] [--connection-kind mixed\|good\|ordinary\|weak_phone\|far_away] [--port <port>] [--game <slug>]` | Before publishing: fill a room on this computer with bots (2 to 16; 8 by default) on the connections players have, for a minute (45 to 600 seconds), and say how it felt to each, what's likely behind anything that didn't feel smooth and what to do (Try online play before publishing, above). Advice only, ending `PASS` or `ADVICE` | none |
| `zaisma play-long [folder] [--play-duration-min <minutes>] [--bot-player-count <count>] [--port <port>] [--game <slug>]` | Before publishing: play the game for ten minutes (4 to 60) on this computer and say what it keeps piling up, where in the code it's made and how to let go of it (Play it long before publishing, above). Advice only, ending `PASS` or `ADVICE` | none |
| `zaisma upload <folder> --game <slug> [--patch-notes "…"] [--publish-when-approved [--match-update-mode next_match\|now\|at_once] [--big-update]] [--picture-compression high_quality\|small\|off] [--code-packing on\|off]` | Check, fix what it can, upload a version, sending only new files, and wait for its scan | Uploading versions, above |
| `zaisma shader <folder> --game <slug> --screen wide\|phone` | Send a shader's folder: each texture as an image of kind `shader_texture` (one the game has already, byte for byte, is used again), waited for until approved, then the shader | `POST /games/:slug/images?kind=shader_texture`, `POST /games/:slug/shaders` |
| `zaisma clip <file> --game <slug> [--still <picture>]` | Send a clip: the MP4 and its first frame as the still, taken in this computer's Chrome unless `--still` gives it | `PUT /games/:slug/clip` |
| `zaisma clip remove --game <slug>` | Remove the game's clip | `DELETE /games/:slug/clip` |
| `zaisma trailer [<file>] --game <slug> [--youtube <link>]` | Send a trailer: an MP4, or with `--youtube` a YouTube video | `PUT /games/:slug/trailer/file`, `PUT /games/:slug/trailer` |
| `zaisma trailer start <seconds> --game <slug>` | Choose where the trailer starts when it plays by itself over the game's art | `PATCH /games/:slug/trailer` |
| `zaisma key-art-video <file> --game <slug>` | Send the key art video | `PUT /games/:slug/key-art-video` |
| `zaisma key-art-video remove --game <slug>` | Remove it | `DELETE /games/:slug/key-art-video` |
| `zaisma update-clip <file> --game <slug>` | Send a clip for an update's page, and answer its id | `PUT /games/:slug/update-clips` |
| `zaisma trailer remove --game <slug>` | Remove the game's trailer | `DELETE /games/:slug/trailer` |
| `zaisma picture <file>... --game <slug> --kind cover\|square\|icon\|key_art\|tall_key_art\|logo\|gallery_picture\|share\|background\|phone_background\|trailer_thumbnail\|update_picture\|achievement_art\|item_picture\|square_item_picture [--focus <x,y>] [--small] [--screenshot] [--show]` | Send pictures from files: a cover or square cover (`--small` for its small size), an icon, a share picture, key art, tall key art, a logo, a trailer thumbnail, gallery pictures (several at once, `--screenshot` to tag them), a big update's pictures (several at once, each answered with its id; `--focus` marks the subject, as for key art), achievement art or a wide or phone background (`--show` shows it once it passes). Every file is checked here first as the API checks it, and the game's room for them all; nothing is sent if one fails. A picture the game already shows, byte for byte, isn't sent again, so a run that stopped partway runs again safely | `POST /games/:slug/images`, `PUT /games/:slug/backgrounds/:screen` |
| `zaisma picture remove <image_id> --game <slug>` | Remove one of the game's pictures | `DELETE /games/:slug/images/:id` |
| `zaisma versions <slug>` | The game and its versions, with preview links | `GET /games/:slug` |
| `zaisma publish <slug> <version_id> [--scheduled-publish-at <time>] [--match-update-mode next_match\|now\|at_once] [--big-update] [--patch-notes "…"]` | Publish, roll back, or publish later | `POST /games/:slug/versions/:id/publish` |
| `zaisma unschedule <slug> <version_id>` | Cancel a publish-later | `DELETE /games/:slug/versions/:id/publish` |
| `zaisma visibility <slug> listed\|unlisted\|private\|draft` | Who can see the game | `PATCH /games/:slug` |
| `zaisma allowed-hosts <slug> [<host> …] [--none]` | The hosts the game server can call; given hosts (or `--none`), sets the whole list | `GET` or `PATCH /games/:slug` |
| `zaisma own-servers <slug> [<url> …] [--none]` | The servers the game connects to from players' browsers; given addresses (or `--none`), sets the whole list | `GET` or `PATCH /games/:slug` |
| `zaisma links <slug>` | The game's registered links, with who each opens for | `GET /games/:slug` |
| `zaisma links set <slug> <link_name> <destination_url> [--on-game-page]` | Add a link, or change the one with that name | `PATCH /games/:slug` with the whole `links` list |
| `zaisma links remove <slug> <link_name>` | Remove a link | `PATCH /games/:slug` with the whole `links` list |
| `zaisma secrets <slug>` | The game's secrets' names and when each was set | `GET /games/:slug/secrets` |
| `zaisma secrets set <slug> <secret_name>` | Set a secret: the value piped in, or typed without showing in a terminal | `PUT /games/:slug/secrets/:secret_name` |
| `zaisma secrets delete <slug> <secret_name>` | Delete a secret | `DELETE /games/:slug/secrets/:secret_name` |
| `zaisma items <slug>` | The game's items, each one's kind, category and price, and its refund policy | `GET /games/:slug/items` |
| `zaisma items set <slug> [file]` | Make the game's items match a JSON file of the whole list (or piped in), kept beside the game: one set per added or changed item, one remove per item gone; `--json` prints the items answer plus `set_item_names` and `removed_item_names`; when players own an item the file leaves out, it keeps those, makes every other change, and stops with `item_has_owners` | `PUT` and `DELETE /games/:slug/items/:item_name` |
| `zaisma items remove <slug> <item_name>` | Remove an item nobody owns | `DELETE /games/:slug/items/:item_name` |
| `zaisma kept-rooms <slug>` | The game's kept rooms, each one's size and when it was last played, and the game's storage | `GET /games/:slug/kept-rooms` |
| `zaisma kept-rooms delete <slug> <room_code>` | Delete a kept room's world; it waits a week before it's erased | `DELETE /games/:slug/kept-rooms/:room_code` |
| `zaisma kept-rooms bring-back <slug> <room_code>` | Bring back a deleted world: as it was during its week, then from its last copy for about 28 days | `POST /games/:slug/kept-rooms/:room_code/bring-back` |
| `zaisma kept-rooms restores <slug> <room_code>` | How far back a world can go, and its restores | `GET /games/:slug/kept-rooms/:room_code/restores` |
| `zaisma kept-rooms restore <slug> <room_code> <restore_to_at>` | Put a world back as it was at a moment in the last 30 days | `POST /games/:slug/kept-rooms/:room_code/restores` |
| `zaisma kept-rooms undo-restore <slug> <room_code> <kept_room_restore_id>` | Undo a world's restore | `POST /games/:slug/kept-rooms/:room_code/restores/:kept_room_restore_id/undo` |
| `zaisma kept-rooms restore-all <slug> <restore_to_at>` | Put every world back as it was at a moment | `POST /games/:slug/kept-room-restores` |
| `zaisma kept-rooms restore-all-status <slug> <kept_room_restore_batch_id>` | How that's going | `GET /games/:slug/kept-room-restores/:kept_room_restore_batch_id` |
| `zaisma kept-rooms undo-restore-all <slug> <kept_room_restore_batch_id>` | Undo it | `POST /games/:slug/kept-room-restores/:kept_room_restore_batch_id/undo` |
| `zaisma kept-rooms erase-now <slug> <room_code>` | Erase a waiting world at once, with the developer's passkey tap | `POST /games/:slug/kept-rooms/:room_code/erase-now` |
| `zaisma rooms <slug>` | The game's live rooms on Zaisma, newest first: each one's code, name, players, spectators and labels, and whether it's kept | `GET /games/:slug/rooms` |
| `zaisma logs <slug> [--follow] [--room-code <code>] [--minimum-level debug\|info\|warn\|error] [--source-kind room\|request\|schedule\|webhook] [--search-text "…"] [--maximum-line-count <count>] [--cursor <next_cursor>]` | What the game server printed, oldest first; `--follow` keeps printing new lines every 2 seconds (with `--json`, one answer per line) | `GET /games/:slug/logs` |
| `zaisma forum [<topic_id>] [--search "words"]` | Your topics and messages, one topic, or a search | `GET /forum`, `GET /forum/:id` |
| `zaisma forum post --kind … --title "…" --category … [--text "…"] [--by-me]` | A public topic | `POST /forum` |
| `zaisma forum message --kind … --title "…" [--text "…"] [--category …] [--game <slug>] [--by-me]` | A private message to Zaisma | `POST /forum` with `"is_public": false` |
| `zaisma forum reply <topic_id> [--text "…"] [--reopen] [--by-me]` | A reply | `POST /forum/:id/posts` |
| `zaisma database <slug>` | The game database's tables, indexes and use this month | `GET /games/:slug/database` |
| `zaisma database query <slug> ["<sql>"] [--values '[…]']` | Run one statement; the SQL in quotes or piped in, the values as a JSON list | `POST /games/:slug/database/query` |
| `zaisma database batch <slug> [<file>]` | Run statements in one transaction, from a JSON file (or piped in) like `[{"sql": "…", "values": […]}]` | `POST /games/:slug/database/batch` |
| `zaisma database export <slug> [<file>]` | Save the whole database: as a SQL dump (a `.sql` file, or printed when there's no file) or a ready SQLite file (`.sqlite`, `.sqlite3` or `.db`) | `GET /games/:slug/database/export`, every part |
| `zaisma database import <slug> [<file>]` | Add a SQL dump (a `.sql` file, or piped in) or a `.sqlite` file, in parts of up to 4 MB cut at whole statements | `POST /games/:slug/database/import`, a part at a time |
| `zaisma database restore <slug> <restore_to_at>` | Put the database back as it was at a moment in the last 30 days, and print the command that undoes it | `POST /games/:slug/database/restores` |
| `zaisma database undo-restore <slug> <database_restore_id>` | Undo a restore: back to just before it | `POST /games/:slug/database/restores/:database_restore_id/undo` |
| `zaisma saves <slug> [--cursor <next_cursor>]` | The players with a save, 100 a page | `GET /games/:slug/saves` |
| `zaisma saves get <slug> <player_id> [--keys '[…]']` | One save; `--keys` a JSON list of localStorage keys | `GET /games/:slug/saves/:player_id` |
| `zaisma saves change <slug> <player_id> ['<items_json>']` | Change some keys: a JSON object like `{"coins": "500", "tutorial_seen": null}`, as an argument or piped in | `PATCH /games/:slug/saves/:player_id` |
| `zaisma saves replace <slug> <player_id> [<file>]` | Replace the whole save from a JSON file (or piped in): `local_storage_items` and `indexeddb_databases`, or what `saves get --json` printed | `PUT /games/:slug/saves/:player_id` |
| `zaisma saves reset <slug> <player_id>` | Reset a save | `DELETE /games/:slug/saves/:player_id` |
| `zaisma saves copies <slug> <player_id>` | A save's earlier versions | `GET /games/:slug/saves/:player_id/copies` |
| `zaisma saves copy <slug> <player_id> <save_copy_id> [--keys '[…]']` | One earlier version | `GET /games/:slug/saves/:player_id/copies/:id` |
| `zaisma saves restore <slug> <player_id> <save_copy_id>` | Make an earlier version the save again | `POST /games/:slug/saves/:player_id/copies/:id/restore` |
| `zaisma export <slug> [--folder <folder>]` | Save everything about the game in a folder (`./<slug>-export` unless `--folder` says), with the database also as a ready `database.sqlite` | `GET /games/:slug/export/download` |
| `zaisma skill [--folder <folder>] [--project] [--yes]` | Install the Zaisma skill into the AI tools on this computer, or update the copies it installed (see Teaching your AI) | none, it writes files on this computer |
| `zaisma pieces [--folder <folder>]` | The game's pieces, the shared building blocks it's made from ([`docs/PIECES.md`](PIECES.md)): each one's name, version, kind, standard, licence and needs, its settings and hooks, where to import it from, and whether its files were changed by hand; and every connection, what each piece works with and whether it's connected (`connections`) | none, it reads the game's folder |
| `zaisma pieces add <source> [--folder <folder>] [--dry-run]` | Add a piece with what it needs: a folder, the `.tgz` that `npm pack` makes, or a name with an optional range, looked up on Zaisma's marketplace (with `ZAISMA_KEY` set) and then on npm. A piece the game already has is left exactly as it is; a version that doesn't fit stops with both versions named and nothing added. A piece that works with one the game has is connected in one line in `pieces/connections.js` (`written_connection_lines`). A piece's code is never run | none for a folder, a `.tgz` or npm; from the marketplace, `game_access` `read` and the key's `piece_fetch_mode` |
| `zaisma pieces update <name> [--version <range>] [--from <source>] [--discard-edits] [--folder <folder>] [--dry-run]` | Move one of the game's pieces to another version: only the one named, and only when everything else in the game accepts it | none, it writes the game's folder |
| `zaisma pieces remove <name> [--discard-edits] [--folder <folder>] [--dry-run]` | Take one piece out of the game, unless another of its pieces needs it; what it needed and nothing needs now is named, never removed, and its lines in `pieces/connections.js` go with it | none, it writes the game's folder |
| `zaisma pieces connect <name> <other_name> [--folder <folder>] [--dry-run]` | Connect two of the game's pieces when one says it works with the other: writes their one line in `pieces/connections.js`, for a line deleted earlier or a version moved into range ([Pieces that work together](PIECES.md#pieces-that-work-together)). `pieces add` writes these lines by itself | none, it writes the game's folder |
| `zaisma pieces newer [--folder <folder>]` | Which of the game's pieces have a newer version where they came from (npm, or Zaisma's marketplace with `ZAISMA_KEY` set), the newest the rest of the game accepts, what holds it back, what the piece's `CHANGELOG.md` says the versions between changed (`changelog_sections`), and the big updates between with their release notes' title and page (`big_updates`); it changes nothing | none for npm; `game_access` `read` for the marketplace |
| `zaisma pieces diff <name> [--folder <folder>] [--from <source>]` | What the game changed in one of its pieces, file by file and line by line, against the files that were added (`changed_files`): what `pieces update --discard-edits` would lose. `--from` for a piece that came from a folder or a `.tgz`; it changes nothing | none for npm or a folder; `game_access` `read` for the marketplace |
| `zaisma pieces sync [<name>] [--folder <folder>] [--from-game] [--dry-run]` | Lays the game server's copy (`zaisma-server/pieces/<name>/`) of each file a piece's game and game server share from the game's (`pieces/<name>/`), the one copy both build from (`laid_files`, each `{ name, file_path, from_file_path, changed_side }`). A game server's copy changed on its own is refused (`piece_server_copy_edited`) unless `--from-game`. Every upload sends the game server's copy laid this way by itself | none |
| `zaisma pieces check <folder> [--fix]` | Check a piece you're making before you publish it: its `piece.json`, the files it lists, that every import is a listed file or a stated need, and the `package.json` beside it. For a pack or preset it opens every file as the marketplace does, and says whether it would be marked No code or Contains code. `--fix` writes `piece.json.js` again from `piece.json` | none, it reads the piece's folder |
| `zaisma pieces publish <folder> [--visibility private\|unlisted\|listed] [--important-update]` | Publish a new version of a piece to Zaisma's marketplace: its own check first, then `piece.json` and exactly the files it lists, then Zaisma's fixed checks. The first version makes the piece, private until you list it. `--important-update` marks a fix every game on an older version should take. Exit codes as for `upload` | `version_access` `publish` |
| `zaisma pieces search [<search_text>] [--kind foundation\|extension\|game_system\|template\|pack\|preset\|skill\|tool] [--standard <name>] [--sort quality\|newest]` | Search the marketplace's listed pieces, the best rated first | any key |
| `zaisma pieces get <source> [--to <folder>] [--dry-run]` | Fetch a piece's files into a folder of its own, running nothing: a skill into this project's AI tools' skills folders (`.claude/skills/<name>` and the rest), anything else into `./<name>`, or `--to`. A copy already there is replaced, and what changed since it is said | `game_access` `read`, and the key's `piece_fetch_mode` |
| `zaisma pieces collections [<search_text>]` | Search the marketplace's listed collections, the latest changed first | any key |
| `zaisma pieces collection <collection_name> [--folder <folder>]` | One collection: each member with `when_to_use`, its range, the newest version in it, and the version the game has (`game_piece_version`, `null` when it hasn't) | `game_access` `read` |
| `zaisma pieces add --collection <collection_name> <member>... [--all] [--folder <folder>] [--dry-run]` | Add the members of a collection the game needs, each named by its full name or its name's last part, at the collection's range, as one add; `--all` adds every member a game holds instead. Notes the collection in `pieces/pieces.json` (`collection_names`) and answers what `pieces add` does, with `collection_name` and `left_out_member_names`. Naming none is refused (`collection_members_not_named`): adding never takes a collection blindly | `game_access` `read` and the key's `piece_fetch_mode` |
| `zaisma rules new [--folder <folder>]` | Start a game's rules in Rust, for [`@zaisma/engine`](https://www.npmjs.com/package/@zaisma/engine): writes `rules/Cargo.toml` and `rules/src/lib.rs`, a small set of rules that builds and runs as it is (what the game remembers, its settings, what a player presses, and one step). The game needs the engine first (`zaisma pieces add @zaisma/engine`); a game that has a rules folder is left as it is (`rules_exist`) | none, it writes files in the game's folder |
| `zaisma rules build [--folder <folder>] [--release]` | Build the game's rules into `rules.wasm`, at the top of the game and beside its game server's code, in about half a second after the first time. `play-locally` runs it by itself when it starts and whenever the rules' source is saved, and the running game takes the new rules and keeps its place. `--release` builds the smaller, faster file to upload, which gives the very same answers. Needs Rust with its `wasm32-unknown-unknown` target (`rust_missing`, `rust_target_missing`); source that doesn't build ends with the compiler's own words (`rules_not_built`). `--json` prints `{ is_built, build_duration_ms, size_bytes, written_paths }`. `upload` never sends the rules' source or its build folder: players get `rules.wasm` | none, it builds on this computer |

- **Closed, like the API.** A command takes only its own flags and arguments: anything else is refused before anything is sent, with the flags it does take. Choices (`visibility`, `--screen`, `--kind`, `--category`, `--match-update-mode`) are checked first too, with the valid list. A flag that takes a value takes it as `--flag value` or `--flag=value`. An old command or flag name answers `renamed_command` or `renamed_field` with the new one (`zaisma show` for `zaisma visibility`; `--notes`, `--publish` and `--at` for `--patch-notes`, `--publish-when-approved` and `--scheduled-publish-at`).
- **`--json` on every command** prints the API's answer as-is, compact, and nothing else on stdout: the same data the MCP gets. On failure it prints the API's `{ "error": { code, message, field, fix, message_for_people, retry_after_sec, help_url } }`, or the same shape without `message_for_people` for the command's own errors (below), where `field` is the flag (`--game`) or argument (`slug`) at fault. `upload --json` prints the version's last answer (`GET /games/:slug/versions/:id`) and sends its progress to stderr; `forum --json` with no topic or search prints both tabs' answers, as `{ "yours": …, "messages": … }`. Without `--json`, the command prints lines for people, and errors go to stderr as `zaisma: <message> <fix> (<code>)`.
- **`upload` fixes two things itself, in what it sends, never in your folder:** files the page, its stylesheets and its modules load from other sites (scripts, styles, fonts, images, import maps and what they import) are downloaded into `zaisma-outside/<site>/<path>` and the game is pointed at them, so they're scanned and served like the rest; pre-compressed files (`.gz`, `.br`, `.unityweb`) are unpacked and the game is pointed at the unpacked names. It works in a temporary folder and prints what it changed (on stderr with `--json`). Before sending, it runs the check: a problem Zaisma would refuse that it doesn't fix stops it with that problem's code, and ones that won't work on Zaisma are printed and it goes on. A download that fails stops it with `outside_file_unreachable`, before anything is sent. Addresses the code connects to while it runs are never downloaded.
- **`upload` packs the code a game starts with into a few files**, in what it sends, for a game of plain modules (12 code files or more that `index.html`'s module scripts import): a browser finds each file only once the one importing it has arrived, so hundreds of them open slowly, on a phone most of all. The packed files go in `packed-code/` and `index.html` starts those; every file of the game's is sent too, exactly as it is, for whatever loads one by its address (a worker, a sound). A module is still run once, as a module, in its order, and its `import.meta.url` is still its own address. An error's place is then a line in `packed-code/`, which names each file above its code. A game already built by a bundler has too few files to change, and one the command can't pack surely the same (an import map with scopes, an import whose address the game's own code works out as it runs, a file that isn't there) is sent as it is, saying why. `--code-packing off` sends any game as it is.
- **`upload` makes the simpler copies of a game's models**, in what it sends, for a game on `@zaisma/engine` 1.26 or newer: each mesh of 1,000 triangles or more in a `.glb` or `.gltf` gets the copies the engine draws it with far off (the same vertices, fewer triangles, straying under a pixel), made by the game's own engine (its WebAssembly alone, run with nothing it can reach: none of the game's JavaScript runs) and kept on this computer for the next upload. Each goes in its primitive's `extras` as `simpler_copies` (`vertex_count`, `index_count`, `radius_m`, `copies` with each one's `index_count` and `error_m`, `index_encoding` `delta_varint` and `indices`): three.js's glTF loader puts them on the geometry's `userData`, the engine draws them from the mesh's first frame, and everything else passes them by. A compressed (Draco, meshopt), sparse or morphing mesh is sent as it is, and the engine makes its own copies as the game plays.
- **`upload` compresses a game's pictures for the graphics card**, in what it sends, for a game on `@zaisma/engine` 1.25 or newer: each picture the engine draws on a thing (a PNG or JPEG, 64 to 4,096 pixels a side in blocks of 4, in a model's materials or named in the game's code, never in a page or a stylesheet) gets a copy in KTX2 with Basis beside it (`wood.png.ktx2`; a model's `hero.glb.0.ktx2`), with its smaller copies, listed in `zaisma-pictures.json` at the game's root. The engine hands each copy to the graphics card still compressed: a quarter of the graphics memory with `--picture-compression high_quality` (the default, close to the picture), an eighth with `small` (a much smaller download, softer; normal maps stay as they are), none with `off`. A model carries a stand-in of each compressed picture's colour instead, four texels a side, and its original beside it (`hero.glb.0.png`), named in the image's `extras` (`compressed_copy_path`, from the game's folder; `original_path`, from the model's): code that reads a model's pictures itself reads `original_path`. A picture file stays as it is. Copies are made on all the computer's cores and kept in `~/.cache/zaisma/picture-copies` (2 GB at most), so the next upload of the same picture takes none.
- **A dropped connection is tried again,** with growing waits for about two minutes, for each call that's safe twice (reads, file sends, the scan's waits) and for a picture once the game's pictures show it didn't land; then it's `server_unreachable` (or `unexpected_answer` for an edge answer without JSON), and running it again sends nothing twice. Each try is said on stderr.
- **`check` ends with exit code 6** when something won't work and `upload` doesn't fix it, and 0 otherwise; `--json` prints the check's answer.
- **A shader's folder** is what `shader` sends and `check` draws (a folder with `image.glsl` is a shader's; any other is a game's). It holds `image.glsl` (the image pass, Shadertoy's `mainImage`), `buffer-a.glsl` to `buffer-d.glsl` if it has buffers, `channels.json` if a pass reads a channel, and the PNG, JPEG or WebP textures `channels.json` names (up to 4, each up to 8 MB). `channels.json` is an object of passes (`image`, `buffer-a` to `buffer-d`), each a list of up to 4 channels shaped as the API's (Backgrounds, above), with a texture named by its file in the folder, `texture_file`, instead of an `image_id`: `{ "image": [{ "channel_index": 0, "input_kind": "buffer", "buffer_name": "a" }, { "channel_index": 1, "input_kind": "texture", "texture_file": "noise.png", "filter": "linear", "wrap": "repeat" }], "buffer-a": [{ "channel_index": 0, "input_kind": "buffer", "buffer_name": "a" }] }`. `filter` and `wrap` take the API's values and defaults. The folder is closed like the command line: a missing `image.glsl` (`no_image_pass`), any other file or a texture no channel names (`unknown_shader_file`), `channels.json` that isn't an object of the folder's passes (`bad_channels_file`), a field it doesn't take (`unknown_field`, saying `texture_file` when it's an `image_id`) or a channel that reads what the folder hasn't got (`bad_shader_channel`) is refused before anything is sent or drawn, with the file and place as `field` (like `channels.json: image[1].texture_file`); hidden files are left out. `zaisma help` shows the folder, and `help --json` gives it as `shader_folder`.
- **`shader`** sends each texture first, using an approved `shader_texture` the game has with the same bytes instead of sending it again, and waits about a minute for one image matching couldn't check (then `shader_texture_not_approved`; run it again once it's approved), then sends the shader, which is checked in a minute or two. `--json` prints `{ "texture_images": [{ "texture_file", "image_id", "added_image" }], "added_shader" }`: each `added_image` is the image's answer as-is (`null` for a texture used again), and `added_shader` the shader's.
- **`check` on a shader's folder** draws it with the shader check's own page and numbers (`packages/cli/shader-check.mjs`, shared with Zaisma's check), in headless Chrome on this computer in software, as the check draws it: `CHROME_PATH`, the system's Chrome, or one Playwright or `@puppeteer/browsers` downloaded (it never downloads one; Node 22 or newer, `needs_newer_node`). `--screen` picks wide (the default) or phone. With no Chrome, it's a check before sending on Zaisma, which needs `--game` and `ZAISMA_KEY` (`no_chrome` otherwise) and sends the textures as `shader` does; a Chrome that can't draw it (`local_chrome_failed`) hands it to Zaisma the same way when `--game` and a key are there, and `--draw-on-zaisma` draws it on Zaisma even with a Chrome here. It prints the compiler's first error, each quality level's time against its most, flashes, the glass Zaisma would put over it and the notes, and saves the sheet beside the folder as `<folder>-<screen>-check.png`. It ends with exit code 6 when the shader doesn't compile, is too slow at a level or flashes; notes never change it. `--json` prints `{ "renderer_kind", "shader_check", "remaining_shader_check_count", "sheet_file", "texture_images" }`: `renderer_kind` `local_chrome` or `zaisma`, `shader_check` the API's shape (its `sheet_url` `null` when drawn here), `remaining_shader_check_count` `null` when drawn here, and `sheet_file` the saved sheet's path.
- **`--scheduled-publish-at`** takes the API's times: ISO 8601 with `Z` or an offset (`2026-11-01T17:00:00Z`, `2026-11-01T17:00+01:00`), nothing else. A time without a zone, like `2026-11-01 17:00`, is refused with the same time and this computer's offset written out, so a script on a server in another time zone never publishes at the wrong hour.
- `--text` can be piped in instead; `--by-me` marks a post as yours, otherwise it says your AI wrote it.
- `database query` prints the rows as a table (blobs as their size), then the rows read and written; `--values` and a batch's file are checked to be JSON lists before anything is sent (`bad_values`, `bad_sql`).
- `database export` won't write over a file that's there (`file_exists`), and writes the file only once every part has come. A `.sqlite` file is the same database, ready for the Node runner (`--database-file game.sqlite`); `--json` prints `{ "dump_sql", "file", "part_count", "read_row_count" }`, with `dump_sql` `null` when it went to a file. `database import` reads a `.sqlite` file into the same SQL export writes; when a part fails, the error says which parts went in, and `--json` prints the parts' answers added up (`part_count`, `statement_count`, `skipped_statement_count`, `read_row_count`, `written_row_count`). `.sqlite` files need Node 22.13 or newer (`needs_newer_node`); `.sql` works on any.
- `export` downloads the whole .zip first, then unpacks it, so a cut connection leaves nothing half-saved; it saves only into a new or empty folder (`folder_not_empty`). `database.sqlite` needs Node 22.13 or newer and a dump under 400 MB; otherwise it prints the `sqlite3` line that makes it. `--json` prints `{ "folder", "file_count", "size_bytes", "database_file" }`, with `database_file` `null` when there's no `database.sqlite`.
- `saves get` prints each key and its text; `--keys`, `saves change`'s object and `saves replace`'s file are checked to be JSON before anything is sent (`bad_keys`, `bad_local_storage_items`). After a change it prints the `saves restore` command that undoes it.

Exit codes, the same for every command:

| Exit code | Name | Means |
| --- | --- | --- |
| 0 | `done` | Done. For upload: the version passed the scan. |
| 1 | `failed` | It didn't work: Zaisma refused the call or couldn't be reached. The error says why and what to do. |
| 2 | `wrong_command` | The command line is wrong (an unknown command, flag or choice, or a missing argument), so nothing was sent. |
| 3 | `held` | upload: the version is held for a person at Zaisma to look at, usually within a day. |
| 4 | `rejected` | upload: the version was rejected. Its review_reason and findings say why and how to fix it. |
| 5 | `still_scanning` | upload: the version was still being scanned after 10 minutes. Check it later with zaisma versions <slug>. |
| 6 | `problems_found` | check: something in the game won't work on Zaisma as it is, and the upload command doesn't fix it; or the shader doesn't compile, is too slow or flashes; or pieces check: the piece wouldn't add or would break in a game; or play-locally --bot-player-count: the bot match failed. The problems say what and how to fix it. |

Errors only the command answers with, beside the API's own codes (it also uses `unknown_field`, `missing_field`, `no_key`, `internal_error` and the `bad_<field>` codes of the choices it checks):

| Code | Means |
| --- | --- |
| `unknown_command` | There's no command by that name. |
| `renamed_command` | The command has a new name; the error names it. |
| `renamed_field` | The flag has a new name; the error names it. |
| `repeated_field` | A flag was given twice. |
| `missing_value` | A flag that takes a value was given none. |
| `takes_no_value` | A flag that takes no value was given one. |
| `conflicting_flags` | Two flags that don't go together were given, like logs --follow and --cursor. |
| `not_a_folder` | The folder to check or upload isn't a folder. |
| `not_a_file` | The file given (of statements, a dump to import, or a save) can't be read. |
| `file_exists` | database export won't write over a file that's already there. |
| `folder_not_empty` | export saves only into a new or empty folder. |
| `needs_newer_node` | Reading or writing a .sqlite file needs Node 22.13 or newer, and drawing a shader in a local Chrome Node 22. |
| `not_a_database` | The .sqlite file to import isn't a SQLite database. |
| `unknown_link` | links remove: the game has no link by that name. |
| `outside_file_unreachable` | upload: a file the game loads from an outside site couldn't be downloaded, so nothing was sent. |
| `too_many_outside_files` | upload: the game loads more than 500 files from outside sites, so nothing was sent. |
| `unpack_failed` | upload: a pre-compressed file couldn't be unpacked, so nothing was sent. |
| `no_image_pass` | shader: the folder has no image.glsl, the shader's image pass. |
| `unknown_shader_file` | A file in a shader's folder isn't one the command reads, or no channel in channels.json names it. |
| `bad_channels_file` | A shader's channels.json isn't JSON, or isn't an object of the folder's passes, each a list of channels. |
| `shader_texture_not_approved` | shader, check: a texture sent for the shader was rejected, or still waits for a person, so the shader wasn't sent. |
| `no_chrome` | check: there's no Chrome on this computer to draw the shader in, and no --game with ZAISMA_KEY to draw it on Zaisma; clip: none to take the still from the clip, and no --still; play-locally --bot-player-count, try-online, play-long: none to open the players in. |
| `local_chrome_failed` | check: the Chrome on this computer couldn't draw the shader; clip: it couldn't take the clip's first frame. |
| `game_server_not_run` | play-locally, try-online, play-long: npx couldn't run @zaisma/game-server, which runs the game on this computer. |
| `engine_missing` | rules: the game's folder has no @zaisma/engine with a rules kit, which the rules are written against and built with. |
| `rules_exist` | rules new: the game already has a rules folder. |
| `no_rules` | rules build: the game has no rules folder with a Cargo.toml. |
| `bad_rules_manifest` | rules build: the rules' Cargo.toml names no package. |
| `rust_missing` | rules build: Rust's cargo isn't on this computer. |
| `rust_target_missing` | rules build: Rust is here without its wasm32-unknown-unknown target. |
| `rules_not_built` | rules build: the rules didn't compile; the message is the compiler's own words. |
| `bad_bot_player_count` | play-locally, try-online, play-long: --bot-player-count isn't a whole number from 1 (2 for try-online) to 16 (8 for play-long). |
| `bad_play_duration_min` | play-long: --play-duration-min isn't a whole number from 4 to 60. |
| `bad_connection_kind` | try-online: --connection-kind isn't mixed, good, ordinary, weak_phone or far_away. |
| `bad_shown_player_count` | play-locally: --shown-player-count isn't a whole number from 0 to --bot-player-count, or came without it. |
| `bad_match_duration_sec` | play-locally, try-online: --match-duration-sec isn't a whole number from 5 (45 for try-online) to 600, or came to play-locally without --bot-player-count. |
| `flag_not_for_bot_match` | play-locally: --on-network or --no-open came with --bot-player-count; nothing but the match's own Chrome opens the bench. |
| `bench_not_started` | play-locally --bot-player-count, try-online, play-long: the bench stopped before it was listening. |
| `game_server_not_started` | play-locally --bot-player-count, try-online, play-long: the game server didn't start, so there was no match; message has its own words. |
| `bot_match_not_run` | play-locally --bot-player-count, try-online, play-long: the match couldn't run, in the Chrome on this computer or on the bench. |
| `server_unreachable` | Zaisma couldn't be reached: no connection, or a wrong ZAISMA_API. |
| `unexpected_answer` | Zaisma answered without JSON, like a page from a network in between. |
| `skill_not_ours` | skill: a zaisma skill this command didn't install is already in that folder, so nothing was written; field names the folder. |
| `install_not_confirmed` | skill: nothing was installed, since nobody answered the question: give --yes to install without it. |
| `bad_piece_source` | pieces: what was given isn't a piece's folder, its .tgz or a name on npm, or its archive can't be trusted. |
| `piece_not_found` | pieces: there's no such piece or version where it was looked for. |
| `piece_source_unreachable` | pieces: npm couldn't be reached, so nothing was changed. |
| `piece_not_addable` | pieces add: the piece is a skill or a tool, which a game never holds: pieces get fetches it. |
| `collection_members_not_named` | pieces add --collection: no member was named; adding never takes a whole collection blindly: name the ones the game needs, or give --all. |
| `piece_not_in_collection` | pieces add --collection: a piece named isn't one of the collection's members. |
| `piece_folder_not_empty` | pieces get: the folder already holds files that aren't a copy of the piece. |
| `piece_not_ready` | pieces publish: the piece's own check found something that refuses it, so nothing was sent. |
| `piece_file_changed` | pieces: a file fetched from Zaisma's marketplace isn't the one its version lists, so nothing was changed. |
| `piece_already_added` | pieces add: the game already has this piece at another version; a piece moves to another version only with pieces update. |
| `piece_not_added` | pieces update, pieces remove, pieces diff, pieces connect: the game has no such piece. |
| `pieces_not_connectable` | pieces connect: neither piece says it works with the other, the game has one at a version the other doesn't work with, or they connect another way (its README shows how). |
| `connections_file_changed` | pieces: the game's pieces/connections.js was changed by hand in another way than deleting a line, so nothing was changed. |
| `piece_version_clash` | pieces: two pieces need versions of the same thing that don't overlap, so nothing was changed; the error says both versions and the ways out. |
| `piece_need_unmet` | pieces: something a piece needs wasn't found, so nothing was changed. |
| `piece_code_unparsed` | pieces add, pieces update: a JavaScript file of a piece version doesn't parse, so a game that took it would fail as it loads; nothing was changed. |
| `piece_edited` | pieces update, pieces remove: the piece's files in the game were changed by hand; --discard-edits loses the edits. |
| `piece_source_needed` | pieces update, pieces diff: the piece came from a folder or a .tgz, so --from must say where the version is (for update, --from <its name> moves it to where it's published). |
| `piece_files_differ` | pieces update --from, pieces diff --from: the same version from that source isn't the same files as the game added; for update, --discard-edits takes that source's files. |
| `piece_not_updatable` | pieces update, pieces diff: a template is copied once and is the game's own. |
| `piece_not_removable` | pieces remove: a template's files are the game's own. |
| `piece_server_copy_edited` | pieces sync: a file a piece's game and game server share was changed in the game server's copy on its own, so nothing was changed; --from-game lays the game's copy over it. |
| `piece_still_needed` | pieces remove: another of the game's pieces needs this one, so nothing was changed. |
| `template_file_exists` | pieces add: a template would write over a file the game already has, so nothing was changed. |
| `bad_pieces_record` | pieces: the game's pieces/pieces.json can't be read. |
| `pieces_record_newer` | pieces: the game's pieces/pieces.json was written by a newer command than this one: run the newest. |
