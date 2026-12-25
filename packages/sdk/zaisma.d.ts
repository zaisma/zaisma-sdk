/**
 * The Zaisma SDK, typed: this file is its reference. One script tag, from the game's top folder,
 * gives a browser game its players (Zaisma accounts and guests) and multiplayer rooms:
 *
 *   <script src="_zaisma/v1.js"></script>
 *
 * Plain JavaScript, no dependencies, MIT licensed, and every part is optional.
 *
 * v1 only gains things: calls, options, fields and values are added, never renamed or removed. Page
 * messages, storage keys and members whose names start with `_` are not part of v1.
 *
 * `Zaisma` is locked once the SDK loads: it, every namespace and every call under it can't be replaced,
 * redefined, deleted or added to, so a call by Zaisma's name is always Zaisma's own. Include the SDK once,
 * and never declare a `Zaisma` of your own at the top of a script (`const Zaisma = …`, `function Zaisma`):
 * the browser refuses that script. Use the global `Zaisma` as it is.
 *
 * For editor and compiler checks, save this file beside your game's folder, not in it, since uploads
 * take no .ts files. On Zaisma it's served beside the SDK as _zaisma/v1.d.ts; in Zaisma's repository
 * it's packages/sdk/zaisma.d.ts. Then put `/// <reference path="../zaisma.d.ts" />` (and in JavaScript,
 * `// @ts-check`) at the top of your script, or list it in jsconfig.json or tsconfig.json. The
 * global `Zaisma` is then typed, and its types are `Zaisma.Room`, `Zaisma.JoinOptions` and so on (in
 * JavaScript, give `let room = null` a JSDoc `@type {Zaisma.Room | null}`, as the example games do).
 *
 * Names follow Zaisma's naming guide: whole words, the unit in the name (`idleTimeoutSec`), and is, has
 * or can for yes or no. An option or event the SDK doesn't take is refused with the list of the ones it
 * does (`error.code` "unknown_option" or "unknown_event"), so a misspelled or old one never goes
 * quietly unused. Errors carry `error.code` ({@link Zaisma.ErrorCode}).
 *
 * Within v1, codes and events only grow: handle unknown ones (a `default` branch), and a new code or event
 * never breaks your game.
 *
 * The Zaisma button shares your game's screen: while it plays on Zaisma, the button sits in the top right
 * corner of the game's frame, over the game, about 64 by 60 CSS px past the phone's safe area. On phones and
 * touch screens it's always there; with a mouse it slides in when the pointer reaches that corner. Keep your
 * own buttons, score and words out of that corner. The developer API's preview_game_page pictures the game
 * playing with the button in place, on a laptop and a phone.
 *
 * Player passes, for rooms and your own servers, need the game played on its zaisma.com page, which
 * checks the browser on Play: joining fails with `error.code` "unchecked" when it couldn't, or when the
 * game was opened anywhere else. A game played off Zaisma (exported, on another site, wrapped for a store)
 * plays online against your own game server only: call {@link Zaisma.setUpOffZaisma} first, and give
 * joinRoom and server.request a serverUrl; without them they fail with "not_on_zaisma".
 *
 * @example
 * const room = await Zaisma.joinRoom();         // joins ?room=CODE if the link has one, else makes a room
 * room.me; room.players; room.roomCode; room.inviteUrl;
 * room.on("message", (message) => {});          // from the game server
 * room.on("players", (players) => {});
 * room.on("connectionStatus", (connectionStatus) => {});
 * room.on("ended", ({ message, endReason }) => {});
 * room.send({ move: "left" });
 * room.leave();
 * await Zaisma.invite(room);                    // share sheet on phones, copies the link elsewhere
 */
declare namespace Zaisma {
  /** The SDK's version: 1 for _zaisma/v1.js. */
  const sdkVersionNumber: 1;

  /** The game's slug, as in zaisma.com/g/<slug>, or null outside Zaisma. */
  const gameSlug: string | null;

  /** This tab's player: their pass, profiles, and asking a guest to sign in. */
  const player: {
    /**
     * This tab's player, with their player pass: the signed-in Zaisma account, with the same player ID in
     * every game, or a guest. joinRoom gets one by itself; call this to let the player into a server of
     * your own. A guest's is kept for the tab, so a guest who reloads stays the same guest (and a guest who
     * bought something keeps one player ID in that browser, in every pass, with what they own), and renewed when
     * it has under 10 minutes left or the player signs in; an account gets a new one each time the game
     * loads, for whoever is signed in then. Fails with error.code "unchecked" when the
     * game isn't played on its zaisma.com page, "not_on_zaisma" when it isn't hosted on Zaisma, and
     * "account_needed" for a guest when the game needs an account for multiplayer or the whole game
     * (its account_requirement setting): ask them to sign in with Zaisma.player.signIn().
     *
     * @example
     * const mine = await Zaisma.player.getPass(); // { id, name, kind, pass, expiresAt }
     * socket.send(JSON.stringify({ pass: mine.pass }));
     */
    getPass(): Promise<PlayerWithPass>;

    /**
     * An account's public profile by player ID, what anyone sees of it, like a name for a leaderboard
     * row. Fails with error.code "no_player" for a guest's ID or a deleted account's, and
     * "bad_player_id" for anything that isn't a player ID.
     *
     * @example
     * const profile = await Zaisma.player.getProfile("player_8f3k2m");
     * scoreRow.textContent = profile.name; // the username: nobody can pass as someone else
     */
    getProfile(playerId: string): Promise<PlayerProfile>;

    /**
     * A player's avatar: the look they keep across Zaisma on the shared body. @zaisma/character dresses every
     * player's character in it by default; a game can switch that off, or use its own characters. With no ID, this
     * tab's player; with one, anyone's, like a player in the room.
     * An account's is the look they chose on zaisma.com/avatar, or a random one until they do; a guest's is
     * random for the time they play, made from their guest ID, so every tab in the room draws them the same and
     * nothing about them is kept. In a game whose @zaisma/character is older than something they wear, that piece
     * comes as the closest one the game has. To put it in a character's state, @zaisma/character's dressAvatar. Fails with
     * error.code "bad_player_id" for anything that isn't a player ID.
     *
     * @example
     * const look = await Zaisma.player.getAvatar(); // { bodyBaseName: "girl", skinColor: "#c68642", wornItemNames: [...], ... }
     * dressAvatar(characters, myCharacterId, look);
     */
    getAvatar(playerId?: string): Promise<Avatar>;

    /**
     * Ask a guest to sign in with their Zaisma account, without leaving the game. Zaisma's page shows a
     * small card beside the game ("Sign in" or make a free account, and "Not now"); signing in opens a
     * new tab, so the game keeps running. Resolves with the account once the player has signed in, and
     * at once when they already are. From then on Zaisma.player.getPass() and joinRoom give the account's pass;
     * rooms the player is already in keep them as the guest they joined as, so join again to play as
     * the account. Call it when the player presses something that needs an account, like Play online
     * in a game whose multiplayer needs one (joinRoom failed with "account_needed"), or Save to
     * leaderboard. A second call while the card is up waits for the same answer. Fails with error.code
     * "sign_in_declined" when the player chose Not now, and "not_on_zaisma" when the game isn't played
     * on its zaisma.com page. There's no time limit: the player may take a few minutes.
     *
     * @example
     * try {
     *   room = await Zaisma.joinRoom();
     * } catch (error) {
     *   if (error.code !== "account_needed") throw error;
     *   await Zaisma.player.signIn(); // { id, name, kind: "account" }
     *   room = await Zaisma.joinRoom();
     * }
     */
    signIn(): Promise<Player>;

    /**
     * Show Zaisma's "Keep your progress" card at the moment the game picks, like right after the player
     * beat a level or found something rare. It's the same card a guest gets by itself after 5 minutes of
     * play (account_offer_enabled; turn that off to pick every moment yourself): it offers a free account
     * so their progress is kept, beside the game, and making one opens a new tab, so the game keeps
     * running. Because it's Zaisma's card, Zaisma's rule on how often holds, however the game asks: at
     * most once a visit, and not for 3 days after the player chose Not now. Resolves with the account
     * once the player has one, and at once when they're signed in already. A second call while the card
     * is up waits for the same answer. There's no time limit: the player may take a few minutes.
     *
     * Fails with error.code "account_offer_too_soon" when the card already showed this visit or the
     * player chose Not now in the last 3 days (the game can't see the card, so it hears it here; show your
     * own message if you like), "sign_in_declined" when the player chose Not now, "cloud_saves_off" when
     * the game has cloud saves off (no progress for the card to keep: ask with Zaisma.player.signIn()
     * instead), "cloud_saves_not_here" when cloud saves don't work where it's played (a tester link, or a
     * Zaisma without accounts), and "not_on_zaisma" when the game isn't played on its zaisma.com page.
     *
     * @example
     * async function levelBeaten() {
     *   try {
     *     const account = await Zaisma.player.offerAccount(); // { id, name, kind: "account" }
     *     showNote("Your progress follows you now, " + account.name + ".");
     *   } catch (error) {
     *     if (error.code !== "account_offer_too_soon" && error.code !== "sign_in_declined") throw error;
     *   }
     * }
     */
    offerAccount(): Promise<Player>;
  };

  /**
   * Join a room: the one joinOptions.roomCode names, else the one the page's link points to
   * (?room=CODE, on the same server: {@link Rooms.linkedServerUrl}), else a new room. Resolves once the
   * room has let the player in, so room.me and room.players are set. On your own servers (serverUrl),
   * it also tells Zaisma which room a signed-in player is in, and that they left it, so their friends'
   * Join works there too ({@link Friends.setRoom}).
   *
   * A room Zaisma named (the page's link, a room from {@link Rooms.list}, a friend's from {@link Friends.list})
   * is joined or refused, never opened anew: one that ended or was never opened fails with room_not_running,
   * and on its Zaisma page the player is told why and offered where to go. A code the game makes up itself
   * (roomCode) still opens its room. From a Watch link ({@link Rooms.isLinkedAsSpectator}) the join is a
   * spectator's unless isSpectator says which.
   *
   * Fails with an error whose code says why and whose message says it in words. The room won't take
   * the player: full, closed (to new players), ended, room_not_running (a room Zaisma named that isn't there), kept_out (removed for the rest of the match),
   * refused (the game server's canJoin said no; the message is its refusalMessage), hosting_paused (the
   * game's hosting is paused this month: its free allowance or its developer's budget or credit is used). No player pass: unchecked, or account_needed for a
   * guest when the game needs accounts (see Zaisma.player.getPass()). The
   * call is set up wrong: unknown_option, bad_room_code, bad_server_url, bad_transport, not_on_zaisma (the game is played
   * off Zaisma without a serverUrl, or before {@link setUpOffZaisma}). Off Zaisma, bad_player_token: your server
   * didn't take the playerToken (get the player a new one and call setUpOffZaisma again). Or connection_closed (the connection closed first, say the game left or the player
   * joined from another tab) and request_failed (Zaisma didn't answer). {@link ErrorCode} has them all.
   *
   * @example
   * const room = await Zaisma.joinRoom();
   * Zaisma.joinRoom({ joinData: { character: "knight" } });   // for the game server's canJoin and onJoin
   * Zaisma.joinRoom({ isListed: true });                        // others find it in room lists
   * Zaisma.joinRoom({ name: "Ana's castle", labels: { Mode: "Classic", Map: "Docks" } });
   * Zaisma.joinRoom({ idleTimeoutSec: 300 });                   // ask "Still there?" after 5 minutes without input
   * Zaisma.joinRoom({ serverUrl: "wss://play.example.com" });  // your own game server
   */
  function joinRoom(joinOptions?: JoinOptions): Promise<Room>;

  /**
   * Set up a game played off Zaisma (exported, on another site, wrapped for a store) to play online against
   * your own game server. Off Zaisma there's no Zaisma pass, so joinRoom and server.request with a serverUrl
   * send the playerToken in its place, and your server says who the player is (startServer's identifyPlayer):
   * a Sign in with Zaisma ID token (same player ID and name as on Zaisma), your game's own token, or null for
   * a guest when your server lets guests in (outsideGuestsEnabled). They join with kind "outside_zaisma",
   * in the same rooms as players from your Zaisma page.
   *
   * On a Zaisma page it changes nothing and resolves { isOffZaisma: false }, so the same code runs in both
   * places. Call it again to replace the token (a new sign-in, or signing out); rooms use the newest one when
   * they reconnect. Off Zaisma there's no Zaisma bar, saves, buy sheet, friends or room lists.
   *
   * Fails with error.code unknown_option, bad_game_slug (not a game slug) and bad_player_token (not text up to 8 KB, or null).
   *
   * @example
   * await Zaisma.setUpOffZaisma({ gameSlug: "star-raiders", playerToken: idToken });
   * const room = await Zaisma.joinRoom({ serverUrl: "wss://play.example.com" });
   */
  function setUpOffZaisma(setUpOptions: SetUpOffZaismaOptions): Promise<OffZaismaSetup>;

  /** Options for {@link setUpOffZaisma}. */
  interface SetUpOffZaismaOptions {
    /** Your game's slug, as its Zaisma link names it, like "star-raiders": the address your server's rooms and requests take. */
    gameSlug: string;
    /** The player's token for your own server, text up to 8 KB: a Sign in with Zaisma ID token or your game's own. Null or left out for a guest. */
    playerToken?: string | null;
  }

  /** What {@link setUpOffZaisma} answers. */
  interface OffZaismaSetup {
    /** False on a Zaisma page (nothing changed); true elsewhere, where joins and requests now carry the playerToken. */
    isOffZaisma: boolean;
  }

  /** Room browsing: the game's listed rooms, which show on its Zaisma page and to the game itself. */
  const rooms: Rooms;

  /** The game's own game server outside any room: requests to its onRequest. */
  const server: Server;

  /**
   * Invite friends. On Zaisma it opens Zaisma's invite sheet, the same as the guide's Share: the
   * room's QR code, link and code, Copy and the share sheet ("opened", or "failed" when the page couldn't
   * open it). On your own site it opens the share sheet on phones, otherwise copies the room's invite link
   * (the game's page without a room). Call it from a button in your game, like on a "waiting for players"
   * screen: it opens only right after the player taps or presses a key in the game, so call it from that
   * tap's handler, and it fails with error.code "needs_player_tap" otherwise. On a page that isn't
   * Zaisma's, around a game hosted on Zaisma, it fails with "not_on_zaisma".
   *
   * @example
   * if ((await Zaisma.invite(room)) === "copied") inviteButton.textContent = "Link copied";
   */
  function invite(room?: Room | null): Promise<InviteStatus>;

  /**
   * Zaisma's chat check: the same check Zaisma runs on its side on every chat message to or from an
   * under-18 account. It stops contact details in any disguise, moving to another app or meeting up,
   * personal details and sexual content, and answers with the words to show the sender. Swearing and
   * slurs are flagged (hasSwearing, hasSlur) but allowed: blocking them is your game's call. For chat
   * between players use {@link Room.chat}, which runs this check on its way; this one is for other text
   * players type. Checks the whole text, up to 2000 characters; a longer one is refused (too_long), never cut.
   *
   * @example
   * const check = await Zaisma.checkChat(typedMessage);
   * if (!check.isAllowed) showError(check.message);
   * else if (check.hasSwearing) showError("No swearing in this game."); // your call
   * else send(check.text);
   */
  function checkChat(text: string): Promise<ChatCheck>;

  /**
   * The signed-in player's Zaisma friends who are playing this game right now, for your own list of
   * them: to join a friend's match, watch it or invite them ({@link Friends.list}). A game never sees
   * friends who aren't playing it, or who's online.
   */
  const friends: Friends;

  /** The player's friends playing this game ({@link friends}). */
  interface Friends {
    /**
     * The player's friends playing this game right now, in any of its rooms or none, as each friend's
     * settings let the player see them: someone who hides what they're playing or appears offline isn't
     * listed. Each comes with the room to join them in when the player could join it, and otherwise why
     * not, the same reasons Join gives on zaisma.com/friends. Kept for 10 seconds, so call it whenever
     * your list opens. Fails with error.code "account_needed" for a guest (ask them to sign in with
     * {@link player.signIn}), and "not_on_zaisma" when the game isn't hosted on Zaisma.
     *
     * @example
     * const { friends } = await Zaisma.friends.list();
     * for (const friend of friends) {
     *   if (friend.roomCode) addRow(friend.name, () => Zaisma.joinRoom({ roomCode: friend.roomCode, serverUrl: friend.serverUrl ?? undefined }));
     *   else addRow(friend.name, null, friend.joinRefusal); // like "room_full" or "friend_not_in_room": see FriendJoinRefusal
     * }
     */
    list(): Promise<FriendList>;
    /**
     * Say which room on your own servers the player is in, or null when they left it, so their friends'
     * Join on Zaisma takes them there: a link to your game's page with ?room=CODE&server=… that
     * joinRoom({ serverUrl }) follows (see {@link Rooms.linkedServerUrl}). joinRoom({ serverUrl }) does this by
     * itself, so call it only when your game has its own netcode. The server must be one of the game's
     * own servers, own_server_urls (error.code "unlisted_server" otherwise), and Zaisma rooms need
     * none of this. The SDK says it again every 2 minutes while the page is open, and a room it stops
     * saying drops off after 5. For a guest it does nothing: guests have no friends. Your server keeps
     * its own door: a friend's Join is only a room link.
     *
     * @example
     * await Zaisma.friends.setRoom({ serverUrl: "wss://play.example.com", roomCode: "K7Q2MX" });
     * await Zaisma.friends.setRoom(null);   // left the match
     */
    setRoom(room: OwnServerRoom | null): Promise<void>;
    /**
     * Offer the player to send another player a friend request, from your own scoreboard, lobby or menu.
     * Zaisma asks the player first on its page ("Send a friend request?", with the name Zaisma knows
     * them by), so nothing is sent without them, and the other player gets it over their game's corner and
     * on zaisma.com/friends. Players can also send one from Players in Zaisma's bar, so a button of your
     * own is optional. Resolves with what happened: "sent"; "cancelled" when the player said no or another
     * question was up; "already_friends"; or "not_taking_requests" when the other player doesn't take them
     * from this one (their settings, their age group, a block, or a guest), which never says which. Your game
     * never hears of requests themselves, only that two players are friends (room.areFriends on your game server, and the
     * passes' tags, from their next join). Fails with error.code "account_needed" for a guest (ask them to
     * sign in with {@link player.signIn}), "bad_player_id" for something that isn't a player's id, and
     * "not_on_zaisma" when the game isn't played on Zaisma.
     *
     * @example
     * // A button beside each player on your end-of-match screen.
     * const { status } = await Zaisma.friends.sendRequest(player.id);
     * if (status === "sent") button.textContent = "Request sent";
     */
    sendRequest(playerId: string): Promise<FriendRequestAnswer>;
  }

  /** What became of a friend request the game offered ({@link Friends.sendRequest}). */
  interface FriendRequestAnswer {
    status: FriendRequestStatus;
  }

  /** "sent", "cancelled" (the player said no), "already_friends", or "not_taking_requests" (never why). */
  type FriendRequestStatus = "sent" | "cancelled" | "already_friends" | "not_taking_requests";

  /** The player's friends playing this game ({@link Friends.list}). */
  interface FriendList {
    /** By name. Empty when none of them are playing it. */
    friends: FriendInGame[];
  }

  /** A friend playing this game. */
  interface FriendInGame {
    /** Their player ID, the same in every game, as in room.players. */
    id: string;
    /** The name to show for them: their username. */
    name: string;
    username: string;
    /** The room to join them in, when the player could join it; null otherwise, with joinRefusal. */
    roomCode: string | null;
    /** Your own server that room is on, for joinRoom's serverUrl; null for a Zaisma room, or with no room. */
    serverUrl: string | null;
    /** Why the player can't join them, or null when they can. */
    joinRefusal: FriendJoinRefusal | null;
  }

  /**
   * Why the player can't join a friend, the same reasons Join gives on zaisma.com/friends, in this order:
   * - game_not_taking_joins: your game turned Join off (friend_joins_enabled false in its settings).
   * - friend_not_taking_joins: the friend's own setting doesn't let this player join them.
   * - private_room: your game turned Join off for their room ({@link Room.setFriendJoinsEnabled}).
   * - room_closed: their room is closed to new players.
   * - room_full: their room has no space (players and held seats).
   * - spectators_full: their room takes no more spectators, for Watch.
   * - friend_not_in_room: they're playing, but not in a room your game told Zaisma of (a Zaisma room, or one on your own servers through {@link Friends.setRoom}).
   *
   * More reasons may come within v1: show a plain "can't join" for one you don't know.
   */
  type FriendJoinRefusal = "game_not_taking_joins" | "friend_not_taking_joins" | "private_room" | "room_closed" | "room_full" | "spectators_full" | "friend_not_in_room";

  /** A room on the game's own servers ({@link Friends.setRoom}). */
  interface OwnServerRoom {
    /** The server, starting with wss:// or https://, like "wss://play.example.com": one of the game's own servers (own_server_urls). */
    serverUrl: string;
    /** Its room code: six characters like "K7Q2MX", from 2 to 9 and A to Z without I or O. */
    roomCode: string;
    /** false: friends' Join shows grayed as "Private room" instead of taking them there. Default true. */
    friendJoinsEnabled?: boolean;
  }

  /**
   * The game's registered links: the sites on its details that it opens, like its store, Patreon,
   * Steam page or Discord ({@link Links.open}). The game can open no other sites.
   */
  const links: Links;

  /** The game's registered links ({@link links}). */
  interface Links {
    /**
     * Open one of the links registered on the game's details, by its link_name, in a new tab. Call it
     * from the player's tap or key press, like a Support us button: links open only right after one, so
     * nothing ever opens by itself (error.code "needs_player_tap" otherwise). On Zaisma, the page shows a
     * card over the game's top corner: "You're leaving Zaisma", your game's name, the full address, Open
     * and Stay. The game keeps running behind it. Resolves with "opened" when a new tab opened, and
     * "stayed" when the player chose Stay or the link can't open for them: guests and under-18 accounts
     * open only links on trusted store, payment and video sites, never chat apps like Discord, and see
     * "This link can't be opened here." instead. The game hears the same "stayed" either way, so it never
     * learns why. Your dashboard and get_game say who each link opens for (who_can_open).
     *
     * Add a path and query under the link's address, so a store can tell what was bought and by whom:
     * the link https://kit.itch.io/sky-hopper with path "/buy" opens https://kit.itch.io/sky-hopper/buy.
     * Another site, or a path outside the link's, never opens.
     *
     * On your own site there's no Zaisma page to look the link up, so give its address there as
     * ownSiteUrl, and it opens straight away. On Zaisma, the registered address opens, whatever
     * ownSiteUrl says.
     *
     * Fails with error.code: unknown_link (no link by that name on the game), bad_link_path,
     * bad_link_query (also when the link's own address already sets that name), bad_own_site_url,
     * needs_player_tap, not_on_zaisma (outside Zaisma without ownSiteUrl), unknown_option, slow_down and
     * request_failed.
     *
     * @example
     * supportButton.onclick = () => Zaisma.links.open("patreon");
     * buyButton.onclick = async () => {
     *   const linkStatus = await Zaisma.links.open("store", { path: "/buy", queryParameters: { item: "sword", player: playerId } });
     *   if (linkStatus === "opened") showNote("Finish buying in the new tab.");
     * };
     * Zaisma.links.open("store", { ownSiteUrl: "https://kit.itch.io/sky-hopper" }); // also works on your own site
     */
    open(linkName: string, linkOptions?: LinkOptions): Promise<LinkStatus>;
  }

  /**
   * For a demo of a game sold elsewhere (update_game full_game_link_name, or a paid game here that names it as its demo): tell
   * Zaisma when the demo is over ({@link Demo.end}).
   */
  const demo: Demo;

  /** A demo's end ({@link demo}). */
  interface Demo {
    /**
     * The demo is over: Zaisma shows its own end-of-demo card over the game, the same in every demo. It says the demo's over and offers
     * the full game's button ("Wishlist on Steam", "Full game on itch.io"), Play again and Favorite. Play again starts the game again
     * from the beginning, so the promise never settles then. Resolves with "closed" when the player closes the card and stays, so the
     * game can show what it likes behind it. Zaisma counts presses on the full game's button for you (get_stats).
     *
     * Not on Zaisma (your own site, or the game's own server's page) there's no card: draw your own end screen and open the full game
     * with Zaisma.links.open, with ownSiteUrl.
     *
     * Fails with error.code: not_a_demo (the game has no full game named), not_on_zaisma and request_failed.
     *
     * @example
     * async function onDemoFinished() {
     *   try {
     *     await Zaisma.demo.end();
     *   } catch (error) {
     *     if (error.code === "not_on_zaisma") showOwnEndScreen();
     *   }
     * }
     */
    end(): Promise<"closed">;
  }

  /**
   * How far players get: name the moments that matter in your game, and your stats show how many plays reach each, how long it takes
   * them, and which one they reached last before they left ({@link Milestones.reach}).
   */
  const milestones: Milestones;

  /** How far players get ({@link milestones}). */
  interface Milestones {
    /**
     * The player reached a milestone: the tutorial's end, the first heist, the second area. Zaisma counts it once a play, as totals with
     * nothing that says who played, and shows it in your stats (get_stats, play_measures). Ten or so named in the order players meet
     * them tell you most. Call it as often as you like; only the first call in a play counts, and off Zaisma it does nothing.
     *
     * milestoneName is lowercase letters, digits and underscores, starting with a letter, up to 40 characters. Throws error.code
     * bad_milestone_name otherwise. Use fixed names, never a player's name or anything they typed.
     *
     * @example
     * function onHeistDone() {
     *   Zaisma.milestones.reach("first_heist");
     * }
     */
    reach(milestoneName: string): void;
  }

  /**
   * The game's items: what the player owns (from their player pass, so it matches what the game's server
   * sees) and what the game sells, priced in the player's currency. Developers set items with set_item;
   * buying comes with Zaisma's buy sheet.
   */
  const items: Items;

  /** The game's items ({@link items}). */
  interface Items {
    /**
     * Whether the player owns a permanent item (bought or granted, not refunded), by its item_name, as their
     * player pass says: a new pass (at most a day old) brings new items. A guest can buy too, and owns what they
     * bought in that browser, as an account does; false for a guest who hasn't.
     * Fails with error.code bad_item_name, not_on_zaisma, unchecked, account_needed and request_failed, as
     * Zaisma.player.getPass() does.
     *
     * @example
     * if (await Zaisma.items.owns("skin_red-dragon")) unlockSkin("red-dragon");
     */
    owns(itemName: string): Promise<boolean>;
    /** Every permanent item the player owns, by item_name; [] for a guest who bought nothing. Fails as {@link Items.owns} does. */
    owned(): Promise<string[]>;
    /**
     * The items the game sells, at the price this player pays: in their currency when the game set a price
     * for it (picked by the player's country), else the main price. Show priceText beside anything sold for
     * coins or gems too: real prices are always shown. Fails with error.code not_on_zaisma, bad_origin,
     * game_unavailable and request_failed.
     *
     * @example
     * for (const item of await Zaisma.items.list()) addShopRow(item.title, item.priceText, item.isOwned);
     */
    list(): Promise<ItemForSale[]>;
    /**
     * Buy an item through Zaisma's buy sheet: on the game's zaisma.com page it opens centered over the game, which
     * keeps running; on your own site a zaisma.com window opens. Open it from your shop or a menu, where the player
     * chose to buy, never in the middle of a fight. The player pays you through your own Stripe
     * account (get_stripe_account), with no cut. A guest buys too, with Apple Pay, Google Pay or a card, and keeps it
     * in that browser under one player ID; nothing changes for your game. Call it from a tap or key press handler. Every player outcome
     * resolves: "bought" (the player's pass owns it at once; pass purchase.receipt to your server to check),
     * "cancelled" (nothing was charged: the player closed the sheet, or already owned the item) or "failed"
     * (declined, or still settling when the sheet closed: a "purchase" event follows if it completes later).
     * Fails with error.code needs_player_tap, bad_item_name, no_item, no_game, not_for_sale,
     * stripe_not_connected, stripe_cannot_take_payments, bad_item_count, bad_game_account_id, bad_owned_count, unknown_option,
     * not_on_zaisma and request_failed: your mistakes, never the player's; for the ones Zaisma finds,
     * error.message ends with the fix (finish setting up Stripe, connect_stripe_account, set_item).
     *
     * @example
     * buyButton.onclick = async () => {
     *   const bought = await Zaisma.items.buy("revive");
     *   if (bought.status === "bought") revivePlayer();
     * };
     */
    buy(itemName: string, buyOptions?: BuyOptions): Promise<BuyResult>;
    /**
     * Listen for the buy sheet opening and closing, and for a purchase on its way to the game (the
     * {@link ItemsEvents}). Purchases come when the game's purchase
     * settings say purchase_delivery "game": the game calls {@link Items.markHandled} first, then hands it
     * over, so a second tab, which gets "already_handled", skips it and it comes once. Each one waiting comes once the game listens, and each new one after the
     * buy sheet completes it. A wrong name fails with error.code "unknown_event". With "game_server",
     * the game server's onPurchase takes purchases instead, and "purchase" and "refund" never fire.
     *
     * @example
     * Zaisma.items.on("purchase", async (purchase) => {
     *   await Zaisma.items.markHandled(purchase.id); // already_handled: another tab took it
     *   if (purchase.itemName === "revive") addRevives(purchase.itemCount);
     * });
     */
    on<EventName extends keyof ItemsEvents>(event: EventName, listener: ItemsEvents[EventName]): this;
    /** Stop listening. */
    off<EventName extends keyof ItemsEvents>(event: EventName, listener: ItemsEvents[EventName]): this;
    /**
     * The player's purchases the game hasn't marked handled, oldest first: each
     * completed one, and each taken back (purchaseStatus "refunded" or "charged_back") after it was
     * handled; at most 50 purchases and 50 refunds at a time. [] for a guest who bought nothing. Fails as {@link Items.owns} does, and with "slow_down".
     */
    unhandled(): Promise<Purchase[]>;
    /**
     * Mark a purchase handed over, so it doesn't come again (or, for one taken back, its refund). Fails
     * with error.code "bad_purchase_id", "no_purchase" (not this player's, or not paid), "already_handled"
     * (another tab or device took it first: don't hand it over twice), "handled_by_server" (purchase_delivery
     * isn't "game": the game server or the developer's own server marks it), "slow_down", and as
     * {@link Items.owns} does.
     *
     * @example
     * await Zaisma.items.markHandled(purchase.id);
     */
    markHandled(purchaseId: string): Promise<void>;
  }

  /**
   * Achievements: what can be achieved in this game, kept on the player's Zaisma profile with your game beside it.
   * Declare them with set_achievement; award one when the player earns it, from your game server
   * (room.awardAchievement), your own server (award_achievement) or here. Zaisma's card shows over the game with its
   * sound by itself, a longer one for a rare achievement, so the game draws nothing. Only players signed in keep them.
   */
  const achievements: Achievements;

  /** The game's achievements ({@link achievements}). */
  interface Achievements {
    /**
     * Every achievement the game has, in the order they were made, each saying whether the player has it: for a list in
     * the game. A guest has none. A secret one the player doesn't have answers null for achievementName, title,
     * description and imageUrl. Fails with error.code not_on_zaisma, bad_pass, slow_down and request_failed.
     */
    list(): Promise<ListedAchievement[]>;
    /**
     * Award the player one of this game's achievements, from the game's page. The page is the player's own browser, so
     * anyone can call this by hand: it works only for one you set page_awards_enabled true for, right for a game with no
     * server. Awarding one they have changes nothing, shows nothing and answers isAlreadyEarned true, so call it each
     * time it's earned. Fails with error.code account_needed (a guest: {@link Player.signIn}, then award again),
     * bad_achievement_name, no_achievement (the game has none by that name), page_awards_off, bad_pass, slow_down,
     * not_on_zaisma and request_failed.
     *
     * @example
     * if (jumpsInARow === 9) Zaisma.achievements.award("cloud_nine").catch(() => {});
     */
    award(achievementName: string): Promise<AchievementAwardResult>;
  }

  /** One of the game's achievements. */
  interface Achievement {
    /** "achievement_…". */
    id: string;
    /** Its name in this game, like "cloud_nine". */
    achievementName: string;
    /** What players see it called. */
    title: string;
    /** What a player did to earn it. */
    description: string;
    /** What share of the game's players have it, from 0 to 100; null until 20 accounts have played. */
    earnedPct: number | null;
    /** Whether at most 10% of the game's players have it. */
    isRare: boolean;
  }

  /** An achievement as {@link Achievements.list} answers it, for the player playing. */
  interface ListedAchievement extends Omit<Achievement, "achievementName" | "title" | "description"> {
    /** Null for a secret one the player doesn't have, as are title and description. */
    achievementName: string | null;
    title: string | null;
    description: string | null;
    /** Its own picture; null for none, and for a secret one the player doesn't have. */
    imageUrl: string | null;
    isSecret: boolean;
    isEarned: boolean;
    /** When the player earned it, an ISO time; null while they haven't. */
    earnedAt: string | null;
  }

  /** What {@link Achievements.award} answers: the achievement, and whether the player had it already. */
  interface AchievementAwardResult {
    achievement: Achievement;
    isAlreadyEarned: boolean;
  }

  /**
   * Avatar items: what a player earns in this game and wears on their avatar in every game on Zaisma, your game
   * credited beside it. Declare them with set_avatar_item (each is one of the starter wardrobe's parts in your
   * colours, with your label); grant one when the player earns it. Only players signed in to Zaisma own them:
   * nothing of a guest is kept.
   */
  const avatarItems: AvatarItems;

  /** The game's avatar items ({@link avatarItems}). */
  interface AvatarItems {
    /** This game's avatar items the player owns, newest first; [] for guests. Fails with error.code not_on_zaisma, bad_pass, slow_down and request_failed. */
    owned(): Promise<AvatarItem[]>;
    /**
     * Give the player one of this game's avatar items, from the game's page. The page is the player's own browser,
     * so anyone can call this by hand: it works only for an item you set page_grants_enabled true for. Grant
     * anything that should be earned from your game server (room.grantAvatarItem) or your own server (the
     * developer API's grant_avatar_item). Granting one the player owns already changes nothing and answers
     * isAlreadyOwned true. Fails with error.code account_needed (a guest: show {@link AvatarItems.showEarned},
     * which offers signing in, then grant again), bad_avatar_item_name, no_avatar_item (the game has none by that
     * name), page_grants_off, bad_pass, slow_down, not_on_zaisma and request_failed.
     *
     * @example
     * try {
     *   const { avatarItem } = await Zaisma.avatarItems.grant("first_flight_wings");
     *   Zaisma.avatarItems.showEarned(avatarItem);
     * } catch (error) {
     *   if (error.code === "account_needed") Zaisma.avatarItems.showEarned({ label: "First flight wings" });
     * }
     */
    grant(itemName: string): Promise<AvatarItemGrantResult>;
    /**
     * Show the player what they just earned: a small card over the top of the game for a few seconds. For a guest
     * on the game's zaisma.com page it says to sign in to keep it, with a Sign in button; it resolves isSignedIn
     * true once they did, and then the game grants the item again. Restyle it through #zaisma-avatar-item-earned.
     *
     * @example
     * const { isSignedIn } = await Zaisma.avatarItems.showEarned({ label: "First flight wings" });
     * if (isSignedIn) await Zaisma.avatarItems.grant("first_flight_wings");
     */
    showEarned(avatarItem: { label: string }): Promise<{ isSignedIn: boolean }>;
  }

  /** One of the game's avatar items, as {@link AvatarItems} answers it. */
  interface AvatarItem {
    /** The item's ID, the same in every game: "avatar_item_…". */
    id: string;
    /** Its name in this game, like "dragon_slayer_cape". */
    itemName: string;
    /** What players see it called. */
    label: string;
    /** The wear slot it's worn in, like "back". */
    slotName: string;
    /** The starter wardrobe's part that draws it (@zaisma/character's AVATAR_ITEMS), like "adventurer_cloak". */
    partItemName: string;
    /** "#rrggbb", the part's main colour on this item; null for a part with none to set. */
    mainColor: string | null;
    /** "#rrggbb", the part's accent on this item; null for a part with none. */
    accentColor: string | null;
  }

  /** What {@link AvatarItems.grant} answers: the item, and whether the player owned it already (then nothing new was made). */
  interface AvatarItemGrantResult {
    avatarItem: AvatarItem;
    isAlreadyOwned: boolean;
  }

  /** An avatar item in a player's look ({@link PlayerProfile.wornAvatarItems}), with the game it came from. */
  interface WornAvatarItem extends AvatarItem {
    /** The game it came from, to credit it; null for Zaisma's own items. */
    game: ProfileGame | null;
  }

  /** The events of {@link items}, each with what its listener gets. */
  interface ItemsEvents {
    /** A completed purchase the game hasn't handled yet: mark it handled, then add what it bought. */
    purchase: (purchase: Purchase) => void;
    /**
     * A purchase taken back (refunded or charged back) after the game handled it: the game decides what to
     * take back, after marking it handled. A permanent item leaves {@link Items.owned} by itself.
     */
    refund: (purchase: Purchase) => void;
    /** The buy sheet opened over the game, which keeps running: pause it here if it shouldn't. */
    sheetOpen: (sheet: SheetEvent) => void;
    /** The buy sheet closed, bought or not; {@link Items.buy} says how it ended. */
    sheetClose: (sheet: SheetEvent) => void;
  }

  /** Which item the buy sheet is for ({@link ItemsEvents}). */
  interface SheetEvent {
    itemName: string;
  }

  /** How {@link Items.buy} buys. */
  interface BuyOptions {
    /** How many of a consumable item, from 1 (1 unless you say). A permanent item is always 1. */
    itemCount?: number;
    /** Your game's own account ID for the player, kept on the purchase and its receipt; null unless you say. */
    gameAccountId?: string | null;
    /** How many of this item the player already has in your game, from 0: the buy screen says "You have 3". Zaisma doesn't count a consumable's uses, so only your game knows; null (unless you say) shows nothing. */
    ownedCount?: number | null;
  }

  /** How a buy ended ({@link Items.buy}). */
  interface BuyResult {
    /**
     * bought: the player paid. cancelled: nothing was charged (the player closed the sheet before paying, or
     * already owned the item). failed: the payment was declined, or was still settling when the sheet closed;
     * if it completes later, the "purchase" event fires for it.
     */
    status: "bought" | "cancelled" | "failed";
    /**
     * The same {@link Purchase} the "purchase" event hands over, with its receipt when bought. On failed it's
     * the purchase when there is one (purchaseStatus "pending" or "failed", receipt ""); null on cancelled.
     */
    purchase: Purchase | null;
  }

  /** A purchase on its way to the game ({@link ItemsEvents}), and the one a {@link BuyResult} carries, as the API's purchase in camelCase. */
  interface Purchase {
    /** Like "purchase_8f2k1x". */
    id: string;
    itemName: string;
    itemKind: "permanent" | "consumable";
    /** How many of the item: 1 for permanent items. */
    itemCount: number;
    /** sale: bought on the buy sheet. grant: given by the developer (grant_item). */
    purchaseSource: "sale" | "grant";
    /** "pending" and "failed" appear only on a failed {@link BuyResult}'s purchase; the events carry the rest. */
    purchaseStatus: "completed" | "refunded" | "charged_back" | "pending" | "failed";
    /** The game's own account ID for the player, when the game gave one to buy or grant_item; else null. */
    gameAccountId: string | null;
    /** What it paid, in the currency's minor units (cents); null for a grant. */
    paidMinorUnits: number | null;
    /** Like "EUR"; null for a grant. */
    currencyCode: string | null;
    /** When it was bought or granted, an ISO time. */
    purchasedAt: string | null;
    /**
     * When the item was taken back, an ISO time: a full refund or a chargeback (purchaseStatus "refunded" or
     * "charged_back"); null otherwise. A partial refund leaves the player owning the item and shows only in
     * the API's refunded_minor_units, so test purchaseStatus, not just refundedAt, for what the player owns.
     */
    refundedAt: string | null;
    /** The signed receipt, for a server of the game's own to check (verifyReceipt in @zaisma/game-server). "" on a failed {@link BuyResult}'s purchase, which never completed. */
    receipt: string;
  }

  /** One item the game sells, for this player ({@link Items.list}). */
  interface ItemForSale {
    itemName: string;
    title: string;
    /** "" for none. */
    description: string;
    /** permanent: owned for good, on every device. consumable: delivered once, then the game keeps count. */
    itemKind: "permanent" | "consumable";
    itemCategory: "cosmetic" | "gameplay" | "content" | "currency";
    /** The price this player pays, in the currency's smallest unit (cents; yen are whole), tax included. */
    priceMinorUnits: number;
    /** Lowercase ISO 4217, like "usd" or "brl". */
    currencyCode: string;
    /** The price as the player reads it, like "$1.99" or "R$ 59,90". */
    priceText: string;
    /** The player owns it (a permanent item), by their pass. */
    isOwned: boolean;
  }

  /**
   * The player's cloud saves, for games that draw their own save screens. With cloud saves on, Zaisma
   * copies the game's own browser saves (localStorage and IndexedDB) to a signed-in player's account
   * with no code, and keeps 5 earlier versions. When two devices played on, the progress played most
   * recently wins and the other is kept as an earlier version: listen for "conflict" to offer the
   * player the other one. When you change a player's save through the API or MCP, the game reloads with
   * it, unless it listens for "developerChange" and rereads its storage instead. Guests' progress stays
   * in their browser, so the calls fail with "account_needed" for them.
   *
   * Every call fails with error.code "account_needed" for a guest, "cloud_saves_off" when the game has
   * cloud saves off, "cloud_saves_not_here" when they don't work where it's played (a tester link, or a
   * Zaisma without accounts), "not_on_zaisma" when the game isn't played on its zaisma.com page,
   * "slow_down" and "request_failed".
   */
  const saves: Saves;

  /**
   * A version the developer published with match_update_mode "now", for a game that isn't in a match
   * (single-player, or in a menu): it's never forced on the player. Listen for "update" and call
   * update.apply() when it suits the game, like at a checkpoint or back at the main menu: the page
   * reloads the game at the new version, with its save. Without a listener, Zaisma offers Update beside
   * the game, and the player gets it then, or the next time they open the game. Matches hear theirs from
   * the room instead (the room's "versionUpdate" event).
   * @example
   * Zaisma.versions.on("update", (update) => {
   *   if (isAtMainMenu()) update.apply();
   *   else pendingUpdate = update; // apply it when the player is back at the menu
   * });
   */
  const versions: Versions;

  /**
   * Whether Zaisma's page covers the game right now, so a game can pause or hold the player's input while it does.
   * coveredBy is "sheet" while one of Zaisma's sheets is open over the game (buying, the guide, Report: the player is
   * busy with it), "card" while one of its cards is over the game's corner (Still there?, Keep your progress; the
   * game stays in view and playable), and null otherwise. Always null outside Zaisma's page (your own site, a
   * local test). Listen for "coveredBy" to hear each change. While a sheet is open, a pointer the game locked
   * (requestPointerLock) is let go so the sheet can be pressed: ask for it again on the player's next press.
   * @example
   * Zaisma.page.on("coveredBy", (coveredBy) => {
   *   if (coveredBy === "sheet") pauseGame();
   *   else resumeGame();
   * });
   */
  const page: Page;

  /** Whether Zaisma's page covers the game ({@link page}), the game's two calls on it, and its game view. */
  interface Page {
    /** "sheet", "card" or null: what of Zaisma's is over the game now. Read-only. */
    readonly coveredBy: CoveredBy;
    /**
     * Why this page loaded: "version_update" when Zaisma reloaded it to move to the version that went live (a match
     * update "now"), "player" when the player reloaded it, null on a first load. Set once, as the page loads.
     * @example
     * if (Zaisma.page.reloadReason === "version_update") showToast("Updated: you're back in your room");
     */
    readonly reloadReason: "version_update" | "player" | null;
    /**
     * The codes of the rooms this tab was in before it reloaded, as a player (not watching): rejoin them with
     * Zaisma.rooms.join(code). Empty on a first load.
     */
    readonly previousRoomCodes: string[];
    /**
     * The rooms this tab was in before it reloaded, in the order joined, each with its labels as the room last had
     * them: tell a party from a match by what the game labelled each (room.setInfo). Empty on a first load.
     * @example
     * const match = Zaisma.page.previousRooms.find((each) => each.labels.kind === "match");
     */
    readonly previousRooms: { roomCode: string; labels: Record<string, string | number> }[];
    /**
     * Opens Zaisma's player card for a player in the game's room, on that player's press in your game (a Card button on a scoreboard): who they are, how
     * the player knows them, Add friend, Mute, Block and Report. Only a player in the room the game is in; the guide beside the game shows it. It opens
     * only right after the player's own press, as Zaisma.invite does: called at any other time, nothing opens.
     * Fails with error.code "bad_player_id" for something that isn't a player's id, and "not_on_zaisma" off Zaisma's page.
     * @example
     * cardButton.onclick = () => Zaisma.page.openPlayerCard(player.id);
     */
    openPlayerCard(playerId: string): Promise<void>;
    /**
     * Ends play from the game's own menu, after its own confirm: the player lands on the game's page, where the guide's Leave lands. Fails with
     * error.code "not_on_zaisma" off Zaisma's page, where the game ends play its own way.
     * @example
     * quitConfirm.onclick = () => Zaisma.page.leave();
     */
    leave(): Promise<void>;
    /**
     * Turns off what Zaisma does so play feels like an app, for a game that needs the browser's own way back. Zaisma's own (full screen, the screen
     * awake, the leave check) are true until the game says false; the browser's habits (zoom, text selection, its menu, page scrolling, its shortcuts,
     * dragging, keyboard focus) are false until the game says true ({@link GameView}). Only the names given change; call it as often as you need,
     * for one screen of the game or for all of it. Off Zaisma's page there's nothing to turn off: it resolves and does nothing.
     * Fails with error.code "unknown_option" for a name it doesn't take, and "bad_game_view" for a value that isn't true or false.
     * @example
     * // A game with a code the player copies out of it.
     * await Zaisma.page.setGameView({ textSelectionEnabled: true });
     */
    setGameView(changes: Partial<GameView>): Promise<void>;
    /**
     * Opens Zaisma's feedback sheet beside the game from the game's own menu, on the player's own press (a Send feedback button): the player picks
     * what it is, writes a line if they want and sends it, with a picture of the game as it was and the moments they marked, straight to you
     * (get_feedback, the feedback_sent webhook event). gameContext says where the player is, as {@link setFeedbackContext} does, for this one.
     * It opens only right after the player's own press: called at any other time it fails with error.code "feedback_not_opened". Resolves once they
     * send it; fails with "feedback_not_sent" when they close it without sending, "bad_game_context" for a gameContext it can't take, and
     * "not_on_zaisma" off Zaisma's page. The game never learns what they wrote or who they are.
     * @example
     * feedbackButton.onclick = () => Zaisma.page.openFeedback({ gameContext: { level: currentLevel, area: currentArea } }).catch(() => {});
     */
    openFeedback(options?: { gameContext?: FeedbackContext }): Promise<void>;
    /**
     * Says where the player is, so it goes with any feedback they send from the guide or the leave step too: up to 8 short facts, each name up to
     * 40 characters and each value up to 100 (a string, number or true or false). Kept until you call it again; {} clears it. Off Zaisma's page it
     * resolves and does nothing. Fails with error.code "bad_game_context" for an object it can't take.
     * @example
     * Zaisma.page.setFeedbackContext({ map: "Docks", round: 4, isRanked: true });
     */
    setFeedbackContext(gameContext: FeedbackContext): Promise<void>;
    /**
     * How far the phone's notch, clock and home bar reach into the game from each edge, in CSS pixels; 0 on every side of a screen without them.
     * For an interface drawn on a canvas: keep its buttons and words at least this far in. In CSS, env(safe-area-inset-top) and the rest already
     * hold the same distances inside a game on Zaisma. Listen for "safeArea" to hear it change (the phone turned). Read-only.
     * @example
     * const place = () => pauseButton.setTop(16 + Zaisma.page.safeArea.topPx);
     * place();
     * Zaisma.page.on("safeArea", place);
     */
    readonly safeArea: SafeArea;
    /** Listen for "coveredBy" or "safeArea": called with the new value each time it changes. A wrong name fails with error.code "unknown_event". */
    on(event: "coveredBy", listener: (coveredBy: CoveredBy) => void): Page;
    on(event: "safeArea", listener: (safeArea: SafeArea) => void): Page;
    off(event: "coveredBy", listener: (coveredBy: CoveredBy) => void): Page;
    off(event: "safeArea", listener: (safeArea: SafeArea) => void): Page;
  }

  /** How far the phone's notch, clock and home bar reach in from each edge ({@link Page.safeArea}), in CSS pixels. */
  interface SafeArea {
    topPx: number;
    rightPx: number;
    bottomPx: number;
    leftPx: number;
  }

  /**
   * The player's own settings, which follow them across every game that uses them: sound, voice, camera, controls,
   * graphics and what shows on screen. Zaisma's page keeps them, on the player's account (or, for a guest, in that
   * browser only), and nothing in them says who the player is. The game menu piece (@zaisma/game-menu) draws the
   * screen for them; a game with a settings screen of its own uses the same record, so a player's choices made in one
   * game are there in the next. A game reads them; it changes them only from the player's own press on its settings
   * screen, never in the player's name. On Zaisma's page, gameVolumePct and voiceVolumePct are the guide's own Sound,
   * which Zaisma already applies to the whole game and to every voice. Off Zaisma's page there's nothing to ask: each
   * call fails with error.code "not_on_zaisma", and the game keeps them its own way.
   * @example
   * const settings = await Zaisma.playerSettings.get();
   * music.volume = settings.musicVolumePct / 100;
   * Zaisma.playerSettings.on("change", (changed) => (music.volume = changed.musicVolumePct / 100));
   */
  const playerSettings: PlayerSettingsCalls;

  /** The player's settings ({@link playerSettings}): get them, change them from the player's own press, and hear changes. */
  interface PlayerSettingsCalls {
    /** The player's settings now, every one of them there (as made, for one the player never changed). Fails with error.code "not_on_zaisma" off Zaisma's page, and "request_failed" when the page doesn't answer. */
    get(): Promise<PlayerSettings>;
    /**
     * Changes the settings the player just changed on the game's settings screen, and answers them all as they are now. Only right after the
     * player's own press or key in the game, as Zaisma.invite: called at any other time it fails with error.code "needs_player_tap". Fails with
     * "unknown_option" for a name it doesn't take, "bad_player_settings" for a value it doesn't take (error.field names it), and "not_on_zaisma"
     * off Zaisma's page.
     * @example
     * musicSlider.onchange = () => Zaisma.playerSettings.set({ musicVolumePct: Number(musicSlider.value) });
     */
    set(changes: Partial<PlayerSettings>): Promise<PlayerSettings>;
    /** Listen for "change": called with every setting as it is now when they change in another game's menu, another tab or Zaisma's own Sound. A wrong name fails with error.code "unknown_event". */
    on(event: "change", listener: (playerSettings: PlayerSettings) => void): PlayerSettingsCalls;
    off(event: "change", listener: (playerSettings: PlayerSettings) => void): PlayerSettingsCalls;
  }

  /** The player's own settings ({@link playerSettings}). Every one is there, as made until the player changes it. */
  interface PlayerSettings {
    /** The whole game's volume, from 0 to 100; 100 as made. On Zaisma's page, the guide's own game volume, which Zaisma applies to every sound the game makes. */
    gameVolumePct: number;
    /** The game's music, from 0 to 100; 100 as made. */
    musicVolumePct: number;
    /** Every other sound of the game's, from 0 to 100; 100 as made. */
    effectsVolumePct: number;
    /** Other players' voices, from 0 to 100; 100 as made. On Zaisma's page, the guide's own voice volume, which Zaisma applies to every voice. */
    voiceVolumePct: number;
    /** How the player talks in voice chat: "open_microphone" (as made), "push_to_talk" (on the key keyBindings.pushToTalk names, else V) or "muted". */
    talkMode: "open_microphone" | "push_to_talk" | "muted";
    /** Whether the player hears other players' voices at all; true as made. */
    otherVoicesEnabled: boolean;
    /** How fast the camera turns, as a share of the game's own speed, from 10 to 300; 100 as made. */
    cameraSensitivityPct: number;
    /** Whether looking up and down is turned over; false as made. */
    invertLookYEnabled: boolean;
    /** Whether the camera stays locked behind the shoulder, in a game with a shoulder camera; false as made. */
    shiftLockEnabled: boolean;
    /** How much the camera moves of its own in a game (steps, shakes, a landing's dip), as a share of the game's own, from 0 (none, for a player it makes unwell) to 100; 100 as made. */
    cameraMotionPct: number;
    /** How wide a first-person view is, as a share of the game's own, from 70 to 140; 100 as made. */
    firstPersonFieldOfViewPct: number;
    /** The keys the player moved, by action name in camelCase, each as KeyboardEvent.code names it ({ jump: "KeyF" }): up to 64, across all their games. An action that isn't here is on the game's own key. Empty as made. */
    keyBindings: Record<string, string>;
    /** The actions the player toggles instead of holding (one press on, the next off), by name in camelCase: up to 64, across all their games. Empty as made. */
    toggledActionNames: string[];
    /** The control schemes the player picked in games' menus (Classic, Modern, left-handed), by name in camelCase, the latest first: up to 16, across all their games. A game uses the first it offers, else its own. Empty as made. */
    controlSchemeNames: string[];
    /** Whether a controller's right stick moves and its left one turns the view; false as made. */
    gamepadSticksSwappedEnabled: boolean;
    /** Whether a controller, or a phone that can vibrate, shakes when the game asks; true as made. */
    rumbleEnabled: boolean;
    /** How big buttons on a touch screen are, as a share of the game's own size, from 50 to 200; 100 as made. */
    touchButtonSizePct: number;
    /** Whether a touch screen's stick is on the right and its buttons on the left, for playing the other way round or with one hand; false as made. */
    touchSidesSwappedEnabled: boolean;
    /** How the game should draw: "automatic" (as made: the game picks from how the device runs), "low", "medium", "high" or "ultra". */
    graphicsMode: "automatic" | "low" | "medium" | "high" | "ultra";
    /** How sharp the game draws: "automatic" (as made: the picture's size follows how busy the device is, so it keeps its frames and stays cool) or "fixed" (always resolutionPct). */
    resolutionMode: "automatic" | "fixed";
    /** The picture's size against the screen's with resolutionMode "fixed", from 50 to 100; 100 as made. */
    resolutionPct: number;
    /** How many frames a second the game draws: "automatic" (what the screen shows and the device holds) or "fixed" (at most maximumFramesPerSec). */
    frameRateMode: "automatic" | "fixed";
    /** The most frames a second with frameRateMode "fixed", from 30 to 240; 60 as made. */
    maximumFramesPerSec: number;
    /** How fine the shadows are: "automatic" follows graphicsMode. */
    shadowsMode: "automatic" | "low" | "medium" | "high" | "ultra";
    /** How much the effects draw: "automatic" follows graphicsMode. */
    effectsMode: "automatic" | "low" | "medium" | "high" | "ultra";
    /** How fine the reflections are: "automatic" follows graphicsMode. */
    reflectionsMode: "automatic" | "low" | "medium" | "high" | "ultra";
    /** Whether what moves fast blurs: "automatic" is as the game made it. */
    motionBlurMode: "automatic" | "off" | "on";
    /** What the player hid from the screen: any of "chat", "player_list", "name_tags" and "bubbles". Empty as made. */
    hiddenParts: ("chat" | "player_list" | "name_tags" | "bubbles")[];
    /** The language the player reads games in: "automatic" (their device's) or a code as browsers name languages, "lt", "pt-BR", "zh-Hans". A game that hasn't got it uses the best it has. "automatic" as made. */
    languageCode: string;
    /** The language the player hears recorded voices in, in games that have them: "automatic" (the words' language) or a code. "automatic" as made. */
    voiceLanguageCode: string;
  }

  /**
   * The game view ({@link Page.setGameView}): while a game plays it gets every input, as an app or a console game would. The browser keeps only the
   * player's ways out (Zaisma's guide key: holding Esc for half a second, or the key the player picked; closing the tab; the phone's own home gesture).
   * The guide's key is Zaisma's alone: Zaisma catches it before the game's own code, and no game can turn it off. A tap of Esc still reaches the game
   * (its pause menu); a game that uses a long hold of Esc loses that gesture. The game's screen_orientation holds a phone
   * to it where the phone allows, and turns off with "either".
   */
  interface GameView {
    /**
     * Play takes the whole screen on phones, tablets and Xbox, and on computers in Chrome and Edge, where the keyboard is held for the game too (Esc and
     * the browser's shortcuts reach it; holding Esc opens Zaisma's guide, and held on for about two seconds the browser leaves full screen). Safari,
     * Firefox and the installed web app on computers fill the window; an iPhone has no full screen.
     * false leaves it, now and on Play. Default true.
     */
    fullScreenEnabled: boolean;
    /** The screen stays awake while the game plays. Default true. */
    screenAwakeEnabled: boolean;
    /** Back (a swipe, a phone's Back, a mouse's or a controller's) and closing the tab ask "Leave the game?" first. Default true. */
    leaveCheckEnabled: boolean;
    /** A pinch or a double tap zooms, as on a web page. Default false. */
    zoomEnabled: boolean;
    /** A press or a drag highlights text, and iOS's editing gestures work, as on a web page. Text fields always can. Default false. */
    textSelectionEnabled: boolean;
    /** A right click or a long press opens the browser's own menu. Text fields always do. Default false. */
    browserMenuEnabled: boolean;
    /** The wheel, a trackpad, the arrows, Space and Page Up and Down scroll the game's page, and the middle button autoscrolls. What the game scrolls itself always does. Default false. */
    pageScrollEnabled: boolean;
    /** The browser's shortcuts (find, save, print, bookmark, zoom, help, Firefox's quick find) and a mouse's side buttons going Back and Forward, and in full screen the keyboard isn't held. Default false. */
    browserShortcutsEnabled: boolean;
    /** Pictures and links drag out of the game, and a file dropped on it opens in its place. A game's own draggable elements and drops always work. Default false. */
    dragEnabled: boolean;
    /** Tab moves between the game's buttons and fields (and out of the game at the end), with focus rings, as on a web page. Default false. */
    keyboardFocusEnabled: boolean;
    /** F8 marks a moment for the player's feedback: its picture and time, with Marked from Zaisma's corner, and nothing opens. false gives F8 to the game; holding the Z on a touch screen still marks. Default true. */
    markMomentEnabled: boolean;
  }

  /** Where the player is in the game, for their feedback ({@link Page.setFeedbackContext}): up to 8 short facts. */
  type FeedbackContext = Record<string, string | number | boolean>;

  /** What of Zaisma's covers the game ({@link page}): one of its sheets, one of its cards, or nothing. */
  type CoveredBy = "sheet" | "card" | null;

  /** A version published "now" ({@link versions}). */
  interface Versions {
    /** Listen for "update". A wrong name fails with error.code "unknown_event". */
    on(event: "update", listener: (update: PendingUpdate) => void): Versions;
    off(event: "update", listener: (update: PendingUpdate) => void): Versions;
  }

  /** A newer version is out ({@link versions}): apply() reloads the game at it, keeping the save. */
  interface PendingUpdate {
    /** The new version, like "version_k2v9q4x7m1p3w8r5t6y0". */
    versionId: string;
    apply(): void;
  }

  /** The player's cloud saves ({@link saves}). */
  interface Saves {
    /**
     * Listen for an event (the {@link SavesEvents}). A wrong name fails with error.code "unknown_event".
     * Listen as the game starts: a conflict settled while the game was opening waits for the game to
     * listen, then arrives at once.
     *
     * @example
     * Zaisma.saves.on("conflict", (conflict) => {});
     * Zaisma.saves.on("developerChange", (change) => {});
     */
    on<EventName extends keyof SavesEvents>(event: EventName, listener: SavesEvents[EventName]): this;
    /** Stop listening. */
    off<EventName extends keyof SavesEvents>(event: EventName, listener: SavesEvents[EventName]): this;
    /**
     * The player's earlier versions in this game, newest first: up to 5, with the one the save is now
     * marked isCurrentSave. Each says why it was kept ({@link SaveCopyReason}).
     *
     * @example
     * const { saveCopies } = await Zaisma.saves.listCopies();
     * for (const copy of saveCopies) addRow(new Date(copy.savedAt).toLocaleString(), copy.copyReason);
     */
    listCopies(): Promise<SaveCopyList>;
    /**
     * One earlier version with what it holds: its localStorage items and IndexedDB databases, so the game
     * can show what's in it ("Level 7, 1,200 coins"). Writing its localStorageItems into localStorage
     * puts that progress in place without a reload, and the next save copies it to the account, but
     * keeps no earlier version of the progress it replaced: {@link Saves.restoreCopy} does. Fails with
     * error.code "bad_save_copy_id" for anything that isn't a save copy ID, and "no_save_copy" when the
     * player has no such copy (copies past the newest 5 are gone).
     *
     * @example
     * const copy = await Zaisma.saves.getCopy(copyId);
     * levelText.textContent = "Level " + (copy.localStorageItems.level ?? "1");
     */
    getCopy(saveCopyId: string): Promise<SaveCopyContents>;
    /**
     * Make an earlier version the player's save again, as the player's own change. The save it replaces
     * is kept first as an earlier version (copyReason "restore"), so going back can be undone. It
     * reloads the game with the restored progress, the way a game that keeps its state in memory needs:
     * resolves just before the reload. Fails with error.code "bad_save_copy_id", "no_save_copy" and the
     * errors every saves call has.
     *
     * @example
     * useOtherButton.onclick = () => Zaisma.saves.restoreCopy(conflict.keptSaveCopy.id);
     */
    restoreCopy(saveCopyId: string): Promise<void>;
  }

  /** The events of {@link saves}, each with what its listener gets. */
  interface SavesEvents {
    /**
     * Two progresses differed (two devices, or a guest who signed in to an account with progress of its
     * own), and Zaisma settled it: the progress played most recently won and is what the game opened
     * with, and the other was kept as an earlier version. Offer the player the other one if you like.
     * It fires on the device whose save was kept or refused, where the choice happened, never on a
     * device that only takes up newer progress (like coming back to a tab after another device played
     * on): that device's earlier save is still in {@link Saves.listCopies}.
     *
     * @example
     * Zaisma.saves.on("conflict", async (conflict) => {
     *   const other = await Zaisma.saves.getCopy(conflict.keptSaveCopy.id);
     *   const where = conflict.winnerKind === "this_device" ? "another device" : "this device";
     *   if (confirm("Use your progress from " + where + " instead (level " + other.localStorageItems.level + ")?")) {
     *     await Zaisma.saves.restoreCopy(conflict.keptSaveCopy.id); // the game reloads with it
     *   }
     * });
     */
    conflict: (conflict: SaveConflict) => void;
    /**
     * You changed the player's save through the API or MCP while they played. Listening means the game
     * takes it in place: Zaisma has already written it into the game's localStorage and IndexedDB, so
     * reread your state from there (without listening, the game reloads instead). The player's progress
     * since their last save is kept as an earlier version.
     *
     * @example
     * Zaisma.saves.on("developerChange", () => {
     *   state.coins = Number(localStorage.getItem("coins") ?? 0);
     *   state.level = Number(localStorage.getItem("level") ?? 1);
     *   redraw();
     * });
     */
    developerChange: (change: DeveloperChange) => void;
  }

  /** The player's earlier versions ({@link Saves.listCopies}). */
  interface SaveCopyList {
    /** Newest first: up to 5. */
    saveCopies: SaveCopy[];
  }

  /** One of the player's earlier versions ({@link Saves.listCopies}). */
  interface SaveCopy {
    /** Its ID, like "save_copy_k2v9q4x7m1p3w8r5t6y0": what getCopy and restoreCopy take. */
    id: string;
    /** When this progress was saved, as an ISO time in UTC. */
    savedAt: string;
    /** Why it was kept. */
    copyReason: SaveCopyReason;
    /** How big it is, in bytes. */
    sizeBytes: number;
    /** It's the same progress as the save now. */
    isCurrentSave: boolean;
    /**
     * The game version that saved it, like "version_k2v9q4x7m1p3w8r5t6y0", as the game's page reported it;
     * null for a save you changed, replaced or reset through the API or MCP, and for one from before Zaisma kept it;
     * a restored save has the restored copy's.
     */
    versionId: string | null;
  }

  /** An earlier version with what it holds ({@link Saves.getCopy}). */
  interface SaveCopyContents extends SaveCopy {
    /** The game's localStorage as it was: every key with its text. */
    localStorageItems: Record<string, string>;
    /**
     * The game's IndexedDB databases as it was ([] when it keeps none), in Zaisma's save format, with
     * records whose binary data and dates are tagged values. restoreCopy puts them back.
     */
    indexeddbDatabases: IndexeddbDatabase[];
  }

  /**
   * One IndexedDB database in a save, in Zaisma's save format, the same as the developer API's
   * get_save_copy answers. Its names (keyPath, autoIncrement, unique, multiEntry, version) are IndexedDB's own.
   */
  interface IndexeddbDatabase {
    name: string;
    /** The database's IndexedDB version: a whole number from 1. */
    version: number;
    stores: IndexeddbStore[];
  }

  /** One object store in an {@link IndexeddbDatabase}. */
  interface IndexeddbStore {
    name: string;
    /** Where each record's key is in its value, or null when keys are kept beside the values. */
    keyPath: string | string[] | null;
    autoIncrement: boolean;
    indexes: IndexeddbIndex[];
    /** Each record as [key, value], in Zaisma's save format: binary data, dates and the like are tagged values. */
    records: [unknown, unknown][];
  }

  /** One index on an {@link IndexeddbStore}. */
  interface IndexeddbIndex {
    name: string;
    keyPath: string | string[];
    unique: boolean;
    multiEntry: boolean;
  }

  /**
   * Why an earlier version was kept: hourly (a routine copy while playing, at most one an hour),
   * account_lost (the account's progress, replaced by a device's played more recently), smaller (the
   * save shrank to under half, usually a reset), restore (the player went back to an earlier version:
   * restoreCopy), device_lost (a device's progress lost to the account's, played more recently) or
   * developer (you changed, reset or restored the save through the API or MCP).
   * More values may come; treat an unknown one as no reason shown.
   */
  type SaveCopyReason = "hourly" | "account_lost" | "smaller" | "restore" | "device_lost" | "developer";

  /** A conflict Zaisma settled ({@link SavesEvents.conflict}). */
  interface SaveConflict {
    /**
     * Whose progress won: "this_device", played more recently, or "account", the account's, which the game
     * opened with. More values may come; treat an unknown one as "account".
     */
    winnerKind: "this_device" | "account";
    /** Where the other progress is kept. */
    keptSaveCopy: SaveCopy;
  }

  /** A change you made to the player's save ({@link SavesEvents.developerChange}). */
  interface DeveloperChange {
    /** When you changed it, as an ISO time in UTC. */
    savedAt: string;
    /** Where the player's progress since their last save is kept, or null when there was none to keep. */
    keptSaveCopy: SaveCopy | null;
  }

  /** What {@link Links.open} takes. Every option is optional. */
  interface LinkOptions {
    /** A path added under the link's address: starts with /, like "/buy", with no ?, #, . or .. parts. Up to 500 characters. */
    path?: string;
    /**
     * Query parameters added to the link's address, like { item: "sword", player: "player_8f3k2m" }:
     * up to 20, each text of up to 500 characters (numbers as String(3)). Never one the link's own address sets.
     * The whole opened address is at most 2,000 characters and each parameter name at most 100.
     */
    queryParameters?: Record<string, string>;
    /**
     * The link's whole address when the game runs on your own site, like "https://kit.itch.io/sky-hopper",
     * where it opens straight away. On Zaisma the address registered for the link opens instead, so keep the two the same.
     */
    ownSiteUrl?: string;
  }

  /**
   * What happened when the game opened a link: opened (in a new tab), or stayed (the player chose Stay, or
   * the link can't open for them). More values may come; treat an unknown one as "stayed".
   */
  type LinkStatus = "opened" | "stayed";

  /** What {@link joinRoom} takes. Every option is optional. */
  interface JoinOptions {
    /**
     * A room's code, like "K7Q2MX": six characters today; they may grow up to 12, so don't depend on the
     * length. By default, the code in the page's link (?room=), else a new room.
     */
    roomCode?: string;
    /**
     * Your own game server's full address, like "wss://play.example.com" (wss://, ws://, https:// or
     * http://), instead of Zaisma rooms. Add it to the game's own servers on Zaisma first, so the game
     * is allowed to connect to it.
     */
    serverUrl?: string;
    /**
     * How to reach a room on your own server (serverUrl, wss:// or https://): "websocket" (the default), or
     * "webtransport", the fast lane: WebTransport, where sends with delivery "latest_only" go as datagrams, so a
     * late one is dropped instead of holding up what comes after it, as PC shooters play. Your server has to
     * serve it (the Node runner's --webtransport-port). Where WebTransport isn't there or doesn't connect in
     * 3 seconds (a network that blocks UDP), the room uses the WebSocket by itself; {@link Room.transport} says
     * which. Zaisma rooms use the WebSocket either way. Anything else is refused with error.code "bad_transport".
     *
     * @example
     * const room = await Zaisma.joinRoom({ serverUrl: "wss://play.example.com", transport: "webtransport" });
     */
    transport?: "websocket" | "webtransport";
    /**
     * true: a new room that shows in room lists, for others to find. By default false: a room only its
     * code and link reach, like a private match ({@link Rooms.quickJoin} lists its new rooms unless given
     * false). Counts only when this player makes the room.
     */
    isListed?: boolean;
    /**
     * false: a new room friends can't Join from Zaisma, shown grayed as "Private room" (codes and links
     * still work). Counts only when this player makes the room.
     */
    friendJoinsEnabled?: boolean;
    /** A new room's name, like "Ana's castle": up to 40 characters. Counts only when this player makes the room. */
    name?: string;
    /**
     * A new room's labels, which players can filter rooms by, like { Mode: "Classic", Map: "Docks" }: up
     * to 4, names up to 16 characters and values up to 24. Counts only when this player makes the room.
     */
    labels?: Record<string, string>;
    /**
     * What the player brings into the room, for the game server's canJoin and onJoin, like the character
     * they picked: plain JSON, up to 4 KB. It comes from the player's browser, so check it like any message.
     */
    joinData?: unknown;
    /**
     * Seconds without input before the player is asked "Still there?", from 30 to 86400 (anything else is
     * refused with error.code "bad_idle_timeout"). By default, the game server's idleTimeoutSec (600, 10 minutes).
     */
    idleTimeoutSec?: number;
    /**
     * false: never ask "Still there?" in this game. The room's own check still applies, except where the
     * game server's idleCheck is "client", as with the relay.
     */
    idleCheckEnabled?: boolean;
    /**
     * true: watch the room instead of playing, where the game server takes spectators (its
     * maximumSpectatorCount). A spectator gets what the room sends everyone, sends nothing ({@link Room.send}
     * throws error.code "spectator_cannot_send"), doesn't count as playing and is never asked "Still there?".
     * A closed or full room can still be watched; a room with nobody playing can't (error.code "room_not_running"),
     * and nor can one whose spectators are all there (error.code "spectators_full"), and a player already
     * playing in it can't watch it too (error.code "already_playing"). Zaisma's Watch opens
     * the game with {@link Rooms.isLinkedAsSpectator} true, and a join into that linked room is a spectator's
     * unless this says false.
     *
     * @example
     * const room = await Zaisma.joinRoom({ isSpectator: Zaisma.rooms.isLinkedAsSpectator });
     */
    isSpectator?: boolean;    /**
     * true (the default): what the game sends at once (in one frame of its loop, say) goes to the room as one
     * message of up to 8, and sends keep under the room's 30 a second by themselves: past that, they wait a few
     * milliseconds and go together instead of coming back "too_fast". Each still reaches the game server's
     * onMessage on its own, in order. A room is billed for each message it gets, so this costs the game less.
     * Rooms on your own server combine only when their game server says it can (game server 1.40 and later).
     * false: every send goes alone and at once, as it's made.
     */
    sendCombiningEnabled?: boolean;
    /**
     * true (the default): a { delivery: "latest_only" } send that's the same as the last one with its latestKey
     * isn't sent, since the room already has it; the first after a reconnect always goes. Reliable sends always go.
     * false: send every one, as when the game server expects a steady stream.
     */
    unchangedSkippingEnabled?: boolean;
  }

  /**
   * A continent code: Africa, Antarctica, Asia, Europe, North America, Oceania, South America. A region
   * the SDK doesn't take is refused with error.code "bad_region".
   */
  type Region = "AF" | "AN" | "AS" | "EU" | "NA" | "OC" | "SA";

  /**
   * What {@link Rooms.quickJoin} takes: joinRoom's options but roomCode and isSpectator, plus region.
   * Pass serverUrl (and optional transport) to quick-join rooms on your own server.
   */
  interface QuickJoinOptions extends Omit<JoinOptions, "roomCode" | "isSpectator"> {
    /** Look for a room in this region only, like "EU", as in {@link RoomList.regions}. */
    region?: Region;
    /** Look for a room with these labels, like { Mode: "Classic" }; a new room gets them. */
    labels?: Record<string, string>;
  }

  /** What {@link Rooms.list} takes. */
  interface ListOptions {
    /** Rooms in this region only, like "EU", as in {@link RoomList.regions}. */
    region?: Region;
    /** Rooms with these labels only, like { Mode: "Classic" }. */
    labels?: Record<string, string>;
  }

  /** What {@link Move.join} takes: joinRoom's options but roomCode, serverUrl and transport, which are the move's own, and isSpectator (moves are for players). */
  interface MoveJoinOptions extends Omit<JoinOptions, "roomCode" | "serverUrl" | "transport" | "isSpectator"> {}

  /** What {@link Room.kick} takes. */
  interface KickOptions {
    /** Keep them out for the rest of the match. */
    keepOut?: boolean;
  }

  /** What {@link Room.setInfo} takes. Leave a field out to keep it; null clears it. */
  interface RoomInfo {
    /** The room's name, like "Ana's castle": up to 40 characters. */
    name?: string | null;
    /** The room's labels, like { Mode: "Classic", Map: "Docks" }: up to 4, names up to 16 characters and values up to 24. */
    labels?: Record<string, string> | null;
  }

  /** Room browsing: the game's listed rooms, which show on its Zaisma page and to the game itself. */
  interface Rooms {
    /**
     * The room code the player's link points to (?room=CODE), or null. Check it to show a menu or a
     * character picker first, then join with what the player picked: joinRoom and quickJoin both follow a link to a Zaisma room.
     */
    readonly linkedRoomCode: string | null;
    /**
     * The game's own server the player's link points to (?server=, beside ?room=), or null: a friend's
     * Join into a room on your own servers ({@link Friends.setRoom}). Only joinRoom({ serverUrl }) follows a
     * link that names a server (the same one); quickJoin follows only links to Zaisma rooms, which name none. A game on
     * its own servers joins with joinRoom({ serverUrl, roomCode: Zaisma.rooms.linkedRoomCode }), using this
     * as serverUrl. Zaisma passes it on only when it's one of the game's own servers (own_server_urls).
     */
    readonly linkedServerUrl: string | null;
    /**
     * true when the player's link is a Watch (?watch=1 beside ?room=), from Zaisma's Watch beside Join: they
     * came to watch the linked room, not to play. joinRoom() into the linked room then joins as a spectator by
     * itself; pass isSpectator to say which yourself.
     */
    readonly isLinkedAsSpectator: boolean;
    /**
     * The game's listed rooms on Zaisma, for a game's own lobby or server browser: rooms with space
     * first (the player's country, then region, then the busiest), up to 50, each with the ping this player
     * can expect in it (expectedPingDurationMs). Never who's in them.
     * Fails with error.code "not_on_zaisma" in a game that isn't hosted on Zaisma.
     *
     * @example
     * const { rooms, playingPlayerCount, regions } = await Zaisma.rooms.list();
     * Zaisma.rooms.list({ region: "EU", labels: { Mode: "Classic" } });   // one region, or rooms with these labels
     */
    list(listOptions?: ListOptions): Promise<RoomList>;
    /**
     * Drop the player into a match: the room their link points to if it has space, otherwise a room
     * assigned by the matchmaker (closest region and busiest room with space first, filling the next
     * room together when a crowd arrives at once), otherwise a new room. Pass serverUrl to quick-join
     * rooms on your own server too. When the linked room can't take them, its Zaisma page says why
     * while they land in another. Rooms with someone the player blocked come after the others, and
     * before a new room; the linked room is the player's own choice.
     *
     * @example
     * const room = await Zaisma.rooms.quickJoin();
     * Zaisma.rooms.quickJoin({ region: "EU", labels: { Mode: "Classic" } });   // a room like that with space, else a new one with those labels
     * Zaisma.rooms.quickJoin({ serverUrl: "wss://play.example.com" });          // quick join on your own server
     */
    quickJoin(quickJoinOptions?: QuickJoinOptions): Promise<Room>;
  }

  /** The game's own game server outside any room ({@link server}). */
  interface Server {
    /**
     * Send a request to the game's own game server, its onRequest(player, request, server), outside
     * any room, and get back what it answers: for a leaderboard, a shop or a daily reward, in
     * single-player games too. The player's pass goes with it, so the server knows who's asking and
     * the player can't pretend to be someone else. The request is plain JSON, up to 16 KB; say what
     * it's for in its type, like a room message. On Zaisma, the game server is the one in your
     * upload's zaisma-server/ folder (or zaisma-server.js); give serverUrl for your own.
     *
     * Fails with error.code: no_request_handler (the game server has no onRequest), game_server_error
     * (onRequest threw, answered something that isn't plain JSON or over 1 MB, or took over 10
     * seconds; you see why with the game server's errors), hosting_paused (the game's hosting
     * on Zaisma is paused this month: its free allowance or its developer's budget or credit is used), too_big, bad_request (not plain JSON), slow_down
     * (over about 120 a minute from one address), bad_pass, account_needed, unchecked,
     * game_unavailable, bad_origin, busy, bad_server_url, not_on_zaisma (the game is played off
     * Zaisma without a serverUrl, or before {@link Zaisma.setUpOffZaisma}), bad_player_token (off Zaisma,
     * your server didn't take the playerToken), unknown_option and request_failed.
     *
     * @example
     * const top = await Zaisma.server.request({ type: "leaderboard" });
     * const { coinCount } = await Zaisma.server.request({ type: "claimDailyReward" });
     * Zaisma.server.request({ type: "buy", itemId: "sword" }, { serverUrl: "https://play.example.com" }); // your own server
     */
    request(request: unknown, requestOptions?: RequestOptions): Promise<unknown>;
  }

  /** How {@link Room.send} and {@link Room.sendBytes} send. */
  interface SendOptions {
    /**
     * "reliable" (the default) reaches the game server in order. "latest_only" may be dropped: while
     * this player's connection is backed up, a newer send with the same latestKey replaces it, and the
     * newest goes once it catches up. For input sent every frame, like where the player aims. On the fast
     * lane to your own server ({@link JoinOptions.transport}), it goes as a datagram when it fits one. Anything
     * else throws error.code "bad_send_option".
     */
    delivery?: "reliable" | "latest_only";
    /**
     * For "latest_only", and needed there: which sends replace each other, up to 40 characters, like
     * "position". latest_only without one throws error.code "bad_send_option".
     */
    latestKey?: string;
  }

  /**
   * One change in a state update: [path, value] sets what's at path to value, [path] removes it, and an
   * empty path replaces the whole state. path is keys of objects and indexes of arrays, from the top.
   */
  type StateChange = [path: (string | number)[]] | [path: (string | number)[], value: unknown];

  /** Options for {@link Server.request}. */
  interface RequestOptions {
    /** Your own game server's address, like "https://play.example.com", instead of Zaisma's. The Node runner answers requests on the same port as its rooms. */
    serverUrl?: string;
  }

  /** A room the player is in: one live match, running one copy of the game server. */
  interface Room {
    /**
     * The room's code, like "K7Q2MX": six characters today; they may grow up to 12, so don't depend on the
     * length. It changes when the game server moves the player (the "moved" event).
     */
    readonly roomCode: string;
    /** This player. */
    readonly me: Player;
    /**
     * Players in the room right now, in join order, this player included, each with why they aren't
     * playing (awayReason), like a player whose connection dropped and who has a few seconds to come back.
     */
    readonly players: readonly ListedPlayer[];
    /** The host's player ID, when the game server gives the host controls (the relay does), else null. */
    readonly hostPlayerId: string | null;
    /** This player is watching, not playing ({@link JoinOptions.isSpectator}): they're never in players. */
    readonly isSpectator: boolean;
    /** How many are watching the room; the "settings" event says when it changes. */
    readonly spectatorCount: number;
    /** Where the socket stands; the "connectionStatus" event says when it changes. Away is awayReason, not this. */
    readonly connectionStatus: ConnectionStatus;
    /**
     * The match is switching to a version just published and stopped for it: true from the moment it stops until this
     * player is back in it (their game reloads meanwhile, when its files changed). Hold the player still while it's true,
     * so nothing they see happens past what the match saved; the online core does. An update that changed only the game
     * server never stops the match, so this stays false through it.
     */
    readonly isSwitchingVersion: boolean;
    /**
     * While the match switches (isSwitchingVersion), whether the game's own files changed, so the page reloads it at the new
     * version and nothing it does meanwhile is kept: it may play on until then. The online core (from 2.4) lets the
     * player's own character run on, sending nothing.
     */
    readonly isReloadingForVersion: boolean;
    /**
     * What this connection uses now: "webtransport" on the fast lane to your own server
     * ({@link JoinOptions.transport}), else "websocket", including when the fast lane didn't connect.
     */
    readonly transport: "websocket" | "webtransport";
    /**
     * Why this player is out of the match: "idle" (no input until the "Still there?" ran out) or "hidden"
     * (the game hidden too long), from the "away" event until "back"; null while they play.
     */
    readonly awayReason: "idle" | "hidden" | null;
    /**
     * The room's link on Zaisma, like "https://zaisma.com/g/sky-hopper?room=K7Q2MX", with &server= for a
     * room on your own server, or null outside Zaisma.
     */
    readonly inviteUrl: string | null;
    /** Shown in room lists. A room that isn't still works by code and link. */
    readonly isListed: boolean;
    /** Taking new players. A closed room lets back only players who were in it. */
    readonly isOpen: boolean;
    /** Zaisma's Join (friends on zaisma.com, Zaisma.friends) offers this room; when false it's grayed as "Private room". */
    readonly friendJoinsEnabled: boolean;
    /** The room's name, like "Ana's castle", or null. */
    readonly name: string | null;
    /** The room's labels, like { Mode: "Classic", Map: "Docks" }. */
    readonly labels: Readonly<Record<string, string>>;
    /**
     * Whether this player can chat at all ({@link Room.chat}): a Zaisma account whose chat setting isn't
     * nobody, playing (not watching). False for guests: they never type, so hide your chat box's input and offer preset
     * phrases or emotes, but keep showing chat: a guest reads, as "chat" events, what players who chose Everyone type.
     */
    readonly canChat: boolean;
    /**
     * Whether this player can talk in voice ({@link Room.voice}): a Zaisma account whose voice setting reaches someone,
     * playing (not watching). A player who can't talk, a guest included, can still join voice to listen.
     */
    readonly canTalk: boolean;
    /**
     * Voice in this room: your game holds the microphone, and Zaisma's room decides whose voices reach this player, by
     * chat's rules (who each player lets hear them, blocks, mutes, and anyone under 18 only where two independent
     * players hear them too), plus your server's teams and ranges (room.setVoiceGroup, setHeardSpeakers). It goes
     * through Cloudflare's media server, so nobody sees anyone's address, and it's on your game's meter as voice.
     * Each player hears up to 16 voices at once (your server can set 1 to 32), the loudest past that.
     * @example
     * await room.voice.join();
     * room.on("speaking", ({ playerId, isSpeaking }) => showMicIcon(playerId, isSpeaking));
     * // Proximity voice: fade and place each voice by distance.
     * for (const other of room.players) room.voice.setSpeakerVolume(other.id, volumeByDistance(other));
     */
    readonly voice: RoomVoice;
    /**
     * When Zaisma will end this match, an ISO time, or null: set once the game's hosting pauses for the
     * month, an hour after the pause (the "ending" event); null again if Zaisma calls the end off (the
     * "endingCancelled" event). Never set in a room on your own server.
     */
    readonly endsAt: string | null;
    /**
     * This player's round trip to the room in milliseconds, smoothed and measured by the room; null until
     * the first measurement, right after joining. The game server reads the same number with
     * room.pingDurationMs(playerId).
     *
     * @example
     * // A ping readout in the corner
     * pingText.textContent = room.pingDurationMs === null ? "" : room.pingDurationMs + " ms";
     */
    readonly pingDurationMs: number | null;
    /**
     * This player's view of the game server's state, when it has stateSyncEnabled: the game server's
     * state, or what its stateView answers for this player. null until the first update, which comes as
     * the player joins; after that it changes with each update (the "state" event). Read it, don't change it.
     *
     * @example
     * function draw() {
     *   const world = room.state;
     *   if (world) for (const [id, body] of Object.entries(world.bodies)) drawBody(id, body);
     *   requestAnimationFrame(draw);
     * }
     */
    readonly state: unknown | null;
    /**
     * The state as it was smoothingOptions.delayMs behind the room's clock (100 unless you say, up to 1000),
     * between the two updates around then: numbers blended in a straight line (integers in between come back
     * as fractions), anything else as the older update had it, and what's in only one of them as it is. So
     * positions move evenly however the updates arrive, a moment behind; an angle that wraps around blends
     * the long way, so blend those yourself. A copy, yours to keep; null until the first update. Anything else
     * for delayMs throws error.code "bad_delay", and other options "unknown_option". Predicting this player's
     * own moves stays your game's.
     *
     * @example
     * function draw() {
     *   const world = room.smoothedState();   // or room.smoothedState({ delayMs: 150 })
     *   if (world) for (const body of Object.values(world.bodies)) drawBody(body.x, body.y);
     *   requestAnimationFrame(draw);
     * }
     */
    smoothedState(smoothingOptions?: SmoothingOptions): unknown | null;

    /**
     * The room's clock now, in epoch milliseconds, estimated from the room's probes (Date.now() until the
     * first one): the same clock as the game server's room.serverTimeMs(), so a time it sends means the
     * same moment for every player.
     *
     * @example
     * // The game server sent { type: "countdown", startsAtMs: room.serverTimeMs() + 3000 }
     * room.on("message", (message) => {
     *   if (message.type === "countdown") startsInMs = message.startsAtMs - room.serverTimeMs();
     * });
     */
    serverTimeMs(): number;
    /**
     * Send a message to the game server: plain JSON, up to 16 KB (more throws error.code "too_big"), about
     * 30 a second at most. Send input when it changes, not every frame. While connectionStatus isn't "open"
     * or the player is away, reliable sends wait and go in order once the room is back, up to 60: past that
     * the oldest is dropped, and an "error" event says "send_queue_full" once. With
     * { delivery: "latest_only", latestKey }, a message may be dropped for a newer one (SendOptions), and one
     * the same as the last with its latestKey isn't sent (JoinOptions.unchangedSkippingEnabled). What the game
     * sends at once goes as one message (JoinOptions.sendCombiningEnabled). A
     * spectator can't send: it throws error.code "spectator_cannot_send". Returns false only when the room
     * is gone (ended, kicked or left), so nothing will ever send.
     *
     * @example
     * room.send({ type: "fire" });
     * // Where the player aims, as it changes: only the newest matters.
     * room.send({ type: "aim", angle }, { delivery: "latest_only", latestKey: "aim" });
     */
    send(message: unknown, sendOptions?: SendOptions): boolean;
    /**
     * Send bytes to the game server (its onBytes), like a compact input: an ArrayBuffer or any typed
     * array, up to 16 KB (more throws error.code "too_big"), counted with messages (about 30 a second at
     * most). Anything else throws error.code "bad_bytes", and a spectator's throws "spectator_cannot_send".
     * Waits like room.send while the room isn't reachable, takes the same sendOptions, and returns false
     * only when the room is gone.
     */
    sendBytes(bytes: ArrayBuffer | ArrayBufferView, sendOptions?: SendOptions): boolean;
    /** Leave the room for good. */
    leave(): void;
    /**
     * Show or hide the room in room lists. From the room's host when the game uses the relay; with a
     * game server of your own, the server decides (its room.setListed). The "settings" event says when it changed.
     */
    setListed(isListed: boolean): void;
    /**
     * Open or close the room to new players; players who were in it can still come back. From the
     * room's host when the game uses the relay; with a game server of your own, the server decides (its
     * room.setOpen). The "settings" event says when it changed.
     */
    setOpen(isOpen: boolean): void;
    /**
     * Turn Zaisma's Join on or off for this room: off, a player's friends see Join grayed as "Private
     * room" on zaisma.com and in {@link Friends.list}. It isn't a lock: a code or link still reaches the
     * room, so close it (setOpen) or answer false from canJoin to keep players out. From the room's host
     * when the game uses the relay; with a game server of your own, the server decides (its
     * room.setFriendJoinsEnabled). The "settings" event says when it changed.
     */
    setFriendJoinsEnabled(isEnabled: boolean): void;
    /**
     * Name and label the room. From the room's host when the game uses the relay; with a game server of
     * your own, the server decides (its room.setInfo). Names and labels players type show on Zaisma's
     * pages only if they pass Zaisma's filter for its pages, which blocks swearing too.
     */
    setInfo(nameAndLabels: RoomInfo): void;
    /**
     * The host removes a player, when the game server gives the host controls (the relay does). They're
     * told the host removed them; keepOut keeps them out for the rest of the match.
     */
    kick(playerId: string, kickOptions?: KickOptions): void;
    /**
     * Whether to hide a player's emotes and phrases: this player muted or blocked them, or there's a
     * block between them either way (never which one made it, so a blocked player is never told).
     */
    isMuted(playerId: string): boolean;
    /** Mute a player for this room. The "muted" event says the list changed. */
    mute(playerId: string): void;
    /** Unmute a player muted for this room. A block stays: {@link Room.unblock} lifts one. */
    unmute(playerId: string): void;
    /**
     * Lift a block this session made of a player. A block between two accounts is undone only on
     * zaisma.com/friends, never from a game.
     */
    unblock(playerId: string): void;
    /**
     * Block a player in the room: a wall both ways, so neither one's emotes and phrases reach the other,
     * and the game server's room.hasBlockBetween says so. When both are Zaisma accounts, Zaisma asks the
     * player beside the game first, and the block then lasts in every game until they undo it on
     * zaisma.com/friends; it ends a friendship, and the blocked player isn't told. Any other block (a
     * guest's, or of a guest) lasts for the session. Resolves true once they're blocked, or false if the
     * player changed their mind. A block never removes anyone from the room.
     */
    block(playerId: string): Promise<boolean>;
    /**
     * Report a player to Zaisma, with what happened in the player's own words if they gave any (details).
     * On Zaisma it opens Zaisma's report sheet beside the game, filled in with the player, reason and words,
     * where the player picks the messages to send and sends it: only reports a player sends there count
     * toward muting someone. Resolves once they send it; rejects with error.code "report_not_sent" when they
     * close it without sending. Off Zaisma (a game's own site) the last chat lines (up to 20) they sent this
     * player, or this player sent them, go with it; nothing else about the reporting player is sent.
     * On Zaisma the reason can be left out: the sheet asks the player. Off Zaisma a report needs one (bad_report).
     */
    report(playerId: string, reason?: ReportReason, details?: string): Promise<ReportAnswer>;
    /**
     * Send a chat message: through the room to the players in it (or chatOptions.toPlayerIds of them) who
     * may chat with this player, on Zaisma's rooms or your own server's runner. It reaches only players in
     * this player's chat group whose settings let them chat with this player, never anyone with a block
     * between them, and never spectators. Your game server's onChat may stop it or send it to fewer
     * players first; then Zaisma's chat filter checks it on its way (messages to and from under-18s
     * always, between adults when your game server turns it on), and Zaisma keeps none of it. Draw the
     * chat yourself: the "chat" event brings the others' messages; show this player's own when it resolves.
     *
     * Resolves { sentAt } once it went, even when nobody could read it (the sender is never told who
     * can't). Rejects with error.code chat_stopped (error.reason says why, like contact_details or
     * stopped_by_game, and error.message is what to show the player), chat_not_allowed (a guest, or chat
     * set to nobody: check {@link Room.canChat} first), chat_empty, chat_too_long (over 2000 characters),
     * chat_too_fast (over 20 in 10 seconds) or connection_closed.
     *
     * @example
     * room.chat(input.value).then(({ sentAt }) => addLine(room.me.name, input.value), (error) => showError(error.message));
     */
    chat(text: string, chatOptions?: ChatOptions): Promise<ChatSent>;
    /**
     * Say whether this player is typing a chat message, for the others' "Emma is typing…": the room tells the
     * players their chat could reach right now (their settings, groups and blocks, or typingOptions.toPlayerIds of
     * them, as {@link Room.chat} takes), and nobody else. No text goes with it. Call it with true on every key
     * and false when the box empties or closes: it's sent once, then again every 3 seconds while it stays true,
     * and it ends for the others by itself when the message arrives or 6 seconds pass without another word. For
     * a player who can't chat ({@link Room.canChat}) it does nothing. Throws error.code "bad_typing" for
     * anything but true or false, "bad_player_id" for toPlayerIds that isn't a list of player IDs, and
     * "unknown_option". A room on a game server older than @zaisma/game-server 2.5 ignores it.
     *
     * @example
     * input.oninput = () => room.setTyping(input.value !== "");
     * room.on("typing", () => { typingLine.textContent = namesOf(room.typingPlayerIds).join(", ") + " typing…"; });
     */
    setTyping(isTyping: boolean, typingOptions?: TypingOptions): void;
    /** The players typing a chat message this player could read, now (the "typing" event says when it changes). Never this player. */
    readonly typingPlayerIds: readonly string[];

    /**
     * Listen for an event. Listening is optional: without "move" and "back" listeners, the SDK follows
     * a move and rejoins by itself; with one, your game decides when.
     *
     * @example
     * room.on("message", (message) => {});
     * room.on("players", (players) => {});
     * room.on("move", (move) => { showLoading(); move.follow(); });
     */
    on<EventName extends keyof RoomEvents>(event: EventName, listener: RoomEvents[EventName]): this;
    /** Stop listening. */
    off<EventName extends keyof RoomEvents>(event: EventName, listener: RoomEvents[EventName]): this;
  }

  /** A room's events, each with what its listener gets. */
  interface RoomEvents {
    /**
     * A message from the game server: the game's own, as it sent it, and the player it came from when the
     * game server passed one player's message on (its fromPlayerId; the relay always does), or null.
     */
    message: (message: any, fromPlayerId: string | null) => void;
    /**
     * Bytes from the game server (its room.broadcastBytes or room.sendBytes): fromPlayerId is the player
     * they came from when the game server passed one player's bytes on (the relay always does), or null.
     */
    bytes: (bytes: Uint8Array, fromPlayerId: string | null) => void;
    /**
     * A state update, when the game server has stateSyncEnabled: state is room.state now, and changes
     * what changed since the last update, or null after a full copy (as the player joins, and after their
     * connection was backed up). Most games read room.state or room.smoothedState() as they draw instead.
     * @example
     * room.on("state", (state, changes) => { scoreText.textContent = String(state.scores[room.me.id]); });
     */
    state: (state: any, changes: StateChange[] | null) => void;
    /**
     * Players joined, left, walked away or came back, or their connection dropped or came back; the same
     * list as room.players.
     * @example
     * // Freeze a player whose connection dropped, and show them reconnecting, until they're back.
     * room.on("players", (players) => {
     *   for (const player of players) {
     *     const body = bodies.get(player.id);
     *     if (body) body.isFrozen = player.awayReason === "lost";
     *   }
     * });
     */
    players: (players: readonly ListedPlayer[]) => void;
    /** Where the socket stands, as room.connectionStatus. */
    connectionStatus: (connectionStatus: ConnectionStatus) => void;
    /** The match ended, with its message and why (endReason). The connection closes. */
    ended: (ended: Ended) => void;
    /**
     * Zaisma will end this match at endsAt (an ISO time, also room.endsAt), because the game's hosting on
     * Zaisma rooms paused for the month: tell your players and save what should last.
     * "ended" follows then.
     */
    ending: (ending: Ending) => void;
    /**
     * Zaisma called off the end the "ending" event announced, because the game's hosting started again:
     * room.endsAt is null, and the match goes on. Optional, as events added after v1 are, so v1's types still fit.
     */
    endingCancelled?: () => void;
    /** The game server or the host removed the player from the room. The connection closes. */
    kicked: (kicked: Kicked) => void;
    /**
     * The same player joined this room from another tab or device, which took over their seat: the match goes on there, and
     * this room object is done (its connection closed, connectionStatus "closed"). Tidy up here as for a player who left:
     * stop sending, take the room's things off screen, and say they're playing somewhere else. Optional, as events added after v1 are.
     * @example
     * room.on("replaced", () => showNotice("You're playing this room in another tab."));
     */
    replaced?: (replaced: { message: string }) => void;
    /** The room's listing, Join switch, name or labels changed, or how many watch: room.isListed, room.isOpen, room.friendJoinsEnabled, room.name, room.labels and room.spectatorCount have the new ones. */
    settings: (settings: RoomSettingsChange) => void;
    /**
     * The game server is sending the player to another room (its room.reserve or room.moveTo). Without
     * a listener the room follows by itself; with one, call move.follow() when your game is ready, or
     * leave and move.join() it as a new room object.
     *
     * It also comes when the player, already playing, picks another room of this game on Zaisma's page
     * (a friend's Join, an invite), with isAskedByPlayer true: the game switches rooms in place instead
     * of reloading. Without a "move" listener, a room with a "moved" listener follows by itself; a room
     * with neither, or a player switching between playing and watching, gets the game reloaded into the
     * new room, as on a first visit.
     */
    move: (move: Move) => void;
    /** This room object moved to another room: same object, new code. A "players" event with the new list follows. */
    moved: (moved: Moved) => void;
    /**
     * "Still there?": idleStatus "asking" when it's time to ask, after idleTimeoutSec without input, with
     * answerTimeoutSec to answer. Listening replaces Zaisma's own "Still there?": a card beside the game
     * on its zaisma.com page, and elsewhere a small plate in the game (restyle the plate with CSS on
     * #zaisma-still-there instead, if you like). Then "answered" (any input), or "timed_out" as the room
     * is told they walked away.
     */
    idle: (idle: Idle) => void;
    /**
     * The player walked away: out of the match, with their seat held for seatHoldDurationSec, unless the
     * game server decides (its onAway). Any input brings them back.
     */
    away: (away: Away) => void;
    /**
     * The player came back after walking away. isSeatHeld true: they're in their held seat again, after
     * the room let them back in. false: the seat ran out, and listening turns off rejoining by itself, so
     * call back.rejoin() to rejoin their old room (it fails if the room is full or over).
     */
    back: (back: Back) => void;
    /** Whose emotes and phrases to hide changed: every player ID room.isMuted is true for. */
    muted: (playerIds: string[]) => void;
    /**
     * The room sent an error, like too_fast, or the SDK has one for the room, like send_queue_full. Joining
     * fails with the same code when the room won't take the player.
     */
    error: (error: RoomError) => void;
    /**
     * The developer published a version with match_update_mode "now" or "at_once" (then it switches right away), and this match moves to it at
     * versionUpdate.appliesAt at the latest (sooner if the game server switches at a good moment). Show a
     * countdown or save; when it switches, the match carries on with this connection open ("versionUpdated"
     * says when), or, when the game's files changed (isReloading), the page reloads the game at the new version
     * and joinRoom() with no code brings the player back into this room. Keys the player holds through the reload still count.
     * Without a listener here, Zaisma's page says an update is coming; with one, your game says it.
     * @example
     * room.on("versionUpdate", ({ appliesAt }) => showBanner(`Updating at ${new Date(appliesAt).toLocaleTimeString()}`));
     */
    versionUpdate: (versionUpdate: VersionUpdate) => void;
    /**
     * The match runs the version it was moving to, and this game stayed loaded: take your countdown down. An update
     * that changed only the game server switches under the match with the connection open, so nothing else says it;
     * after one that reloads the game (isReloading), the reloaded game starts fresh and never hears this.
     * @example
     * room.on("versionUpdated", () => hideBanner());
     */
    versionUpdated?: (versionUpdated: { versionId: string }) => void;
    /**
     * A room message reached this room and its game server has no onRoomMessage, so every player's game hears
     * it: from another room of the game (senderKind "room", fromRoomCode), its game server outside rooms
     * ("server") or the developer (the API and MCP, "developer"), like an announcement or a live event starting.
     * Zaisma shows nothing: your game decides. A game server with onRoomMessage takes it instead.
     * @example
     * room.on("roomMessage", ({ message }) => { if (message.kind === "blood_moon") startBloodMoon(); });
     */
    roomMessage?: (roomMessage: RoomMessage) => void;
    /**
     * Another player's chat message reached this player ({@link Room.chat}). Messages from players this
     * player muted or blocked never come. hasSwearing and hasSlur flag what Zaisma allows: hide or blur
     * them if your game doesn't. (Optional here only so games written for v1's events still fit.)
     */
    chat?: (chatMessage: ChatMessage) => void;
    /** A voice started or stopped speaking, this player's own included, from its level on this device ({@link Room.voice}). */
    speaking?: (speaking: Speaking) => void;
    /**
     * The voices this player hears changed, or one of them muted or unmuted their own microphone: who's in
     * {@link RoomVoice.speakerPlayerIds} and {@link RoomVoice.microphoneMutedPlayerIds} now.
     */
    voiceSpeakers?: (voiceSpeakers: { playerIds: string[]; microphoneMutedPlayerIds: string[] }) => void;
    /**
     * A player started or stopped typing a chat message this player could read ({@link Room.setTyping}).
     * Never a muted or blocked player's, and never this player's own.
     */
    typing?: (typing: Typing) => void;
  }

  /** The "typing" event's answer. */
  interface Typing {
    playerId: string;
    isTyping: boolean;
  }

  /** What {@link Room.setTyping} takes. */
  interface TypingOptions {
    /** Tell only these players in the room, as the message itself will go ({@link ChatOptions.toPlayerIds}). */
    toPlayerIds?: string[];
  }

  /** The "speaking" event's answer. */
  interface Speaking {
    playerId: string;
    isSpeaking: boolean;
  }

  /** What {@link RoomVoice.join} takes. */
  interface VoiceOptions {
    /** Join with the microphone muted (push-to-talk starts here). */
    isMuted?: boolean;
    /** Join to listen only, without asking for the microphone: for a Listen only button. join() again from a tap asks for it, to talk. */
    isListeningOnly?: boolean;
    /**
     * For a room on your own server: a voice ticket your server signed (voiceTicket in @zaisma/game-server, with the
     * game's ticket secret from create_ticket_secret), naming the voice channel and this player's team and range. Rooms
     * on Zaisma need none.
     */
    ticket?: string;
  }

  /** A room's voice: {@link Room.voice}. */
  interface RoomVoice {
    /**
     * Join the room's voice: asks for the microphone when the player can talk ({@link Room.canTalk}) and you didn't
     * ask for isListeningOnly, else joins to listen. Guests join to listen: they hear players who chose Everyone. A no
     * to the microphone (from the player or browser, or the game's microphone_enabled setting off) still joins, to
     * listen ({@link RoomVoice.isListeningOnly}), and the room's "error" event says microphone_refused, so you can say
     * how to allow it; join() again from a tap asks again and, allowed, switches to talking. Resolves once connected;
     * rejects with voice_not_allowed (a spectator), voice_unavailable (no microphone, or one another app holds: join with
     * isListeningOnly to listen) or hosting_paused. Call it from a tap or key press: browsers play sound only after one.
     * A guest who listens is on your meter as voice like anyone: to leave guests out, don't join them, and your server
     * can silence anyone (room.setHeardSpeakers(guestId, [])), which stops what they cost too.
     */
    join(voiceOptions?: VoiceOptions): Promise<void>;
    /** Leave voice: the microphone stops and nobody's voice comes. Leaving the room does it too. */
    leave(): void;
    /** On your own server: new rules for this player (a team switch, a range), as a new ticket from your server for the same channel. */
    updateTicket(ticket: string): void;
    /**
     * Mute or unmute this player's microphone, for push-to-talk or a mute button. Muted, it sends almost nothing, and the
     * players who hear this one are told ({@link RoomVoice.microphoneMutedPlayerIds}), so their games can cross the speaker out.
     */
    setMicrophoneMuted(isMuted: boolean): void;
    /** Whether this player's own microphone is muted ({@link RoomVoice.setMicrophoneMuted}, or joined with isMuted). */
    readonly isMicrophoneMuted: boolean;
    /** Whether this player is in voice with a microphone: false before joining, and for a player who joined to listen. */
    readonly hasMicrophone: boolean;
    /**
     * How loud a voice is on this device right now, 0 to 100 (about -60 dB to 0 dB), measured ten times a second: any
     * voice in {@link RoomVoice.speakerPlayerIds}, or this player's own microphone (0 while it's muted). 0 for a voice
     * that isn't heard. For a speaker icon whose waves follow the voice: ease toward it each frame.
     *
     * @example
     * function draw() {
     *   for (const playerId of room.voice.speakerPlayerIds) setWaves(playerId, room.voice.levelPctOf(playerId));
     *   requestAnimationFrame(draw);
     * }
     */
    levelPctOf(playerId: string): number;
    /** A voice's volume here, 0 to 100 (100 unless you set it), for proximity voice or a volume slider. At 0 it isn't sent at all. */
    setSpeakerVolume(playerId: string, volumePct: number): void;
    /** Where a voice sits left to right, -100 (left) to 100 (right), 0 unless you set it. */
    setSpeakerPan(playerId: string, panPct: number): void;
    /**
     * A voice's sound after its volume, for your own effects (a radio's crackle, a muffled wall): disconnect it and
     * connect it through your own nodes to {@link RoomVoice.outputNode}. Null while that voice isn't heard.
     */
    audioNodeOf(playerId: string): AudioNode | null;
    /** The Web Audio context voices play through, or null before joining. */
    readonly audioContext: AudioContext | null;
    /**
     * Where voices go to the speakers, in {@link RoomVoice.audioContext}, or null before joining. Echo cancellation
     * hears what plays through it, so the microphone doesn't send it back: connect your effects here, not to the
     * context's destination, and your game's own sound too, made in this context, while players talk on speakers.
     */
    readonly outputNode: AudioNode | null;
    /** The players whose voices reach this player now (the "voiceSpeakers" event says when it changes). A player with no microphone is never one. */
    readonly speakerPlayerIds: readonly string[];
    /** Those of {@link RoomVoice.speakerPlayerIds} who muted their own microphone (the "voiceSpeakers" event says when it changes). */
    readonly microphoneMutedPlayerIds: readonly string[];
    readonly isJoined: boolean;
    /** Whether this player can talk, as {@link Room.canTalk}. */
    readonly canTalk: boolean;
    /** Joined without a microphone: a guest, a player who can't talk, one who joined with isListeningOnly, or one who said no to the microphone. */
    readonly isListeningOnly: boolean;
  }

  /** What {@link Room.chat} takes. */
  interface ChatOptions {
    /** Send it to only these players in the room (like a team), from room.players. All players when left out. */
    toPlayerIds?: string[];
  }

  /** {@link Room.chat}'s answer once the message went. */
  interface ChatSent {
    /** When the room sent it, as an ISO time. */
    sentAt: string;
  }

  /** A chat message another player sent ({@link Room.chat}), as the "chat" event brings it. */
  interface ChatMessage {
    fromPlayerId: string;
    text: string;
    /** It swears: Zaisma allows it; hide it if your game doesn't. */
    hasSwearing: boolean;
    /** It has a slur: Zaisma allows it too; your game and its moderators decide. */
    hasSlur: boolean;
    /** When the room sent it, as an ISO time. */
    sentAt: string;
  }

  /**
   * The codes {@link Room.chat} rejects with: chat_stopped (the game server's onChat or Zaisma's filter
   * stopped it: error.reason and error.message say why), chat_not_allowed, chat_empty, chat_too_long,
   * chat_too_fast, bad_player_id, busy (try again in a moment), ended, spectator_cannot_send and
   * connection_closed. More codes may come within v1: show the error's message.
   */
  type ChatErrorCode = "chat_stopped" | "chat_not_allowed" | "chat_empty" | "chat_too_long" | "chat_too_fast" | "chat_not_here" | "bad_player_id" | "busy" | "ended" | "spectator_cannot_send" | "connection_closed";

  /**
   * Why {@link Room.chat} was stopped (error.reason with chat_stopped): "stopped_by_game" (your game
   * server's onChat), the filter's {@link ChatCheckReason}s, "chat_paused" (the sender's chat is paused
   * for now) or "not_allowed_to_chat". More values may come.
   */
  type ChatStoppedReason = "stopped_by_game" | ChatCheckReason | "chat_paused" | "not_allowed_to_chat";

  /** What {@link Room.smoothedState} takes. */
  interface SmoothingOptions {
    /** How far behind the room's clock to draw, in milliseconds, from 0 to 1000. By default 100. */
    delayMs?: number;
  }

  /** Why a match ended (the "ended" event). More may come within v1: treat one you don't know like "game". */
  type EndReason = "game" | "no_players" | "hosting_paused" | "kept_room_deleted" | "game_unavailable" | "game_server_stopped";

  /** The match ended (the room's "ended" event). */
  interface Ended {
    /** What the game server said with room.end, or Zaisma's words when it ended the match; "" when none. */
    message: string;
    /**
     * Why: "game" (the game server's room.end), "no_players" (a spectator's room emptied of players),
     * "hosting_paused" (the game's hosting paused for the month), "kept_room_deleted" (the developer deleted
     * the kept room), "game_unavailable" (the game was taken down or made private) or "game_server_stopped"
     * (the game server failed and couldn't go on).
     */
    endReason: EndReason;
  }

  /** Zaisma will end the match (the room's "ending" event). */
  interface Ending {
    /** When, an ISO time, also room.endsAt. */
    endsAt: string;
  }

  /** This room object moved (the room's "moved" event). */
  interface Moved {
    /** The room it's in now. */
    roomCode: string;
    /** The room it left. */
    fromRoomCode: string;
    /** True when the player picked the room on Zaisma's page (a friend's Join, an invite), false when the game server moved them. */
    isAskedByPlayer: boolean;
  }

  /** The "Still there?" question (the room's "idle" event). */
  interface Idle {
    /** "asking": show the question. "answered": the player gave input. "timed_out": no answer, and the room hears they walked away. */
    idleStatus: "asking" | "answered" | "timed_out";
    /** How long the player has to answer, in seconds: 30. */
    answerTimeoutSec: number;
  }

  /** A room message, as the room's "roomMessage" event hands it over. */
  interface RoomMessage {
    /** The message as sent: plain JSON, up to 16 KB. */
    message: unknown;
    /** Who sent it: another room's game server, the game server outside rooms, or the developer. */
    senderKind: "room" | "server" | "developer";
    /** The code of the room that sent it, or null unless senderKind is "room". */
    fromRoomCode: string | null;
    /** When it was sent, an ISO time. */
    sentAt: string;
  }

  /** A match moving to a version published "now" (the room's "versionUpdate" event). */
  interface VersionUpdate {
    /** The version it moves to, like "version_k2v9q4x7m1p3w8r5t6y0". */
    versionId: string;
    /** When it switches at the latest, an ISO time. */
    appliesAt: string;
    /** The game's own files changed, so the page reloads the game at the new version; false: the match switches with the connection open. */
    isReloading: boolean;
  }

  /** A player, as the room shows them to everyone. */
  interface Player {
    /** Their player ID, like "player_8f3k2m". An account's is the same in every game; a guest's is temporary. */
    id: string;
    /** The name shown for them: the account's name, or a guest's like "Swift Otter 42". */
    name: string;
    /** A signed-in Zaisma account, or a guest. */
    kind: PlayerKind;
  }

  /** A player in the room's list (room.players): who they are, and why they aren't playing. */
  interface ListedPlayer extends Player {
    /**
     * Why this player isn't playing: "idle" or "hidden" (the game server kept them, onAway), or "lost"
     * (their connection dropped and they have reconnectTimeoutSec to come back); null while they play.
     */
    awayReason: "idle" | "hidden" | "lost" | null;
  }

  /**
   * A signed-in Zaisma account, a guest, or a player your own server let in from outside Zaisma
   * (outside_zaisma: a game played off Zaisma, {@link setUpOffZaisma}). More values may come; treat an unknown one as "guest".
   */
  type PlayerKind = "guest" | "account" | "outside_zaisma";

  /** What anyone sees of an account on its profile, zaisma.com/@username ({@link player.getProfile}). */
  interface PlayerProfile {
    /** The account's player ID, the same in every game. */
    id: string;
    /** The name to show for them in games: their username, so nobody can pass as someone else. */
    name: string;
    /** Their username: unique ignoring case, 3 to 20 letters, numbers and underscores. It can change; the ID never does. */
    username: string;
    /** The name they chose to show beside @username on their profile, once checked; null when none. */
    displayName: string | null;
    /** What they wrote about themselves, once checked; null when none or when their profile is private. */
    bio: string | null;
    /** Links they chose to show (only adults can), up to 3; [] otherwise or when their profile is private. */
    linkUrls: string[];
    /** Their profile page. */
    profileUrl: string;
    /** True when they show their profile to friends only: strangers then see only the name, username and published games. */
    isProfilePrivate: boolean;
    /** Games they made that anyone can find, newest first. */
    publishedGames: ProfileGame[];
    /** Games they played lately, newest first, when they show those to anyone; [] otherwise. */
    playedGames: (ProfileGame & { playedPeriod: PlayedPeriod })[];
    /** The game they're playing right now, when they show that to anyone; null when they aren't, don't show it, appear offline, or the game isn't out yet. */
    playingNow: ProfileGame | null;
    /** Their avatar's look, which @zaisma/character dresses them in unless a game switches it off ({@link player.getAvatar}). */
    avatar: Avatar;
    /**
     * The avatar items in that look that they earned in games, each already in avatar as its wardrobe part in its
     * colours, so the game draws it without knowing it: what it is, and the game it came from (null: Zaisma's own).
     * Show the credit where you show the item, like "Dragon slayer's cape, from Frostbound".
     */
    wornAvatarItems: WornAvatarItem[];
    /** Their headshot, a WebP picture Zaisma takes of their avatar in 3D: the picture Zaisma shows for them. Null on the local bench. */
    headshotUrl: string | null;
  }

  /**
   * A player's avatar: one look on the shared body, as names from the free starter wardrobe and the body
   * (@zaisma/character's avatar lists them all).
   */
  interface Avatar {
    /** The body: "boy", or "girl", a shape of the same body, so everything worn fits both. */
    bodyBaseName: "boy" | "girl";
    /** "#rrggbb", one of the body's skin tones. */
    skinColor: string;
    /** "fighter_hair", "swept_shag_hair", "long_layered_hair", "wolf_cut_hair", "high_tail_hair", "swept_spikes_hair", "long_straight_hair", "half_tied_hair", "twin_tails_hair", "soft_bob_hair", "low_braid_hair", "ribbon_queue_hair", "loose_queue_hair", "tousled_hair", "curtain_hair", "quiff_hair", "curly_hair", "undercut_hair", "pixie_hair", an older look's "crop_hair", "bob_hair" or "ponytail_hair", or null for none. */
    hairName: string | null;
    /** "#rrggbb". */
    hairColor: string;
    /** "#rrggbb". */
    eyeColor: string;
    /** The face's eyes, as the body names them, like "girl_smiling". */
    eyesName: string;
    /** The face's mouth, as the body names it, like "side_grin". */
    mouthName: string;
    /** What they wear, at most one item in each wear slot, like ["grid_jacket", "joggers", "running_shoes", "rounded_backpack"]. */
    wornItemNames: string[];
    /** Each worn item's colours, in the same order: "#rrggbb", or null where the item keeps its own (mainColor) or has no accent (accentColor). */
    wornItemColors: { itemName: string; mainColor: string | null; accentColor: string | null }[];
  }

  /** A game on a profile. */
  interface ProfileGame {
    slug: string;
    title: string;
    /** The game's page on Zaisma. */
    pageUrl: string;
  }

  /** Roughly when a player last played a game: a profile never shows a time. More values may come; treat an unknown one as "earlier". */
  type PlayedPeriod = "today" | "this_week" | "this_month" | "earlier";

  /** This tab's player and their player pass (Zaisma.player.getPass()). */
  interface PlayerWithPass extends Player {
    /**
     * The player pass: a standard EdDSA JWT (header typ "pass+jwt") any server can check against the
     * game's own keys at https://rooms.zaisma.com/v1/pass-keys/<gameSlug>. It proves only who the player is: its sub
     * is the player's ID, kind says guest or account, aud is the game, pass_version_number is 1. A
     * guest's pass also carries their name; an account's name comes from its profile
     * (https://rooms.zaisma.com/v1/players/<id>). An account's pass says how its chat reaches:
     * who_reads_my_chat (friends, my_age_band or everyone; nobody while its chat is stopped), chat_reading_enabled,
     * an opaque chat_group_id (chat_group_…) that differs in every game, network_seal (its network, sealed for
     * Zaisma's witness rule alone), and v1's who_can_chat as a stricter stand-in. Zaisma never tells a game anyone's
     * age; a game could guess which chat group is the younger one from its size. It carries its friends and
     * blocks, never as a list of players anyone can read: player_tag_id, its own opaque tag in this game
     * (player_tag_…), friend_player_tag_ids, its friends' tags (up to 200), and block_player_tag_ids, the
     * tags of the accounts it has a block with, either way (up to 100). An account in a Zaisma party carries
     * party_tag_id (party_tag_…, the same for every member, different in every game) and is_party_leader, and
     * nothing else about the party. Your own server checks it with
     * verifyPass, then two players with passesAreFriends(first, second), canChat(first, second) before
     * passing chat between them, passesHaveBlockBetween(first, second) before matching them
     * together, and passesAreInSameParty(first, second) to seat a party together, all from @zaisma/game-server; guests never type, read only players who chose Everyone, and are never anyone's friend.
     */
    pass: string;
    /** When the pass runs out, as an ISO time in UTC. */
    expiresAt: string;
  }

  /**
   * Where a room's socket stands: "connecting" (joining, or rejoining after back.rejoin()), "open",
   * "reconnecting" (it dropped and the SDK is connecting again) or "closed" (for good, or while the player
   * is away with their seat gone or their connection dropped, until they're back). Whether the player is
   * in the match is {@link Room.awayReason}, not this.
   */
  type ConnectionStatus = "connecting" | "open" | "reconnecting" | "closed";

  /** Whether a room shows in room lists, takes new players and is offered by Zaisma's Join, and its name and labels. */
  interface RoomSettings {
    isListed: boolean;
    isOpen: boolean;
    friendJoinsEnabled: boolean;
    name: string | null;
    labels: Record<string, string>;
  }

  /** The room's settings changed, or how many watch (the room's "settings" event). */
  interface RoomSettingsChange extends RoomSettings {
    spectatorCount: number;
  }

  /** Why the player was removed from the room, and whether they're kept out for the rest of the match. */
  interface Kicked {
    /** Why, in words to show the player. */
    message: string;
    isKeptOut: boolean;
  }

  /** The game server is sending the player to another room ({@link RoomEvents.move}). */
  interface Move {
    /** The room they're being sent to. */
    roomCode: string;
    /**
     * True when the player picked this room on Zaisma's page while playing (a friend's Join, an invite), false when the game
     * server sent them. Ignoring a player's move leaves them where they are, so follow it unless the game can't leave now.
     */
    isAskedByPlayer: boolean;
    /** Move this room object there: the old connection closes and the new one opens. */
    follow(): void;
    /** Join it as a new room object instead, on the same server as this one: leave this one first. */
    join(moveJoinOptions?: MoveJoinOptions): Promise<Room>;
  }

  /** The player walked away ({@link RoomEvents.away}). */
  interface Away {
    /** "idle": no input and no answer to "Still there?". "hidden": the game was hidden for 2 minutes in a real-time room. */
    awayReason: "idle" | "hidden";
    /** How long the room holds their seat, in seconds. */
    seatHoldDurationSec: number;
  }

  /** The player is back after walking away ({@link RoomEvents.back}). */
  interface Back {
    /** Their room. */
    roomCode: string;
    /** true: they're in their held seat again, and rejoin does nothing. false: the seat ran out, so call rejoin. */
    isSeatHeld: boolean;
    /** Rejoin their old room when the seat ran out. Fails if it's full or over. */
    rejoin(): void;
  }

  /** An error the room sent. */
  interface RoomError {
    code: RoomErrorCode;
    /** What happened, in words. */
    message: string;
    /** The code's page, `https://zaisma.com/developers/errors/<code>`: what it means, its causes and what to do. */
    helpUrl: string;
  }

  /**
   * The codes a room's errors have, in its "error" event and when joining fails:
   * - room_full: the room has no space.
   * - room_closed: the room is closed to new players.
   * - ended: the match is over.
   * - kept_out: the player was removed for the rest of the match.
   * - refused: the game server's canJoin turned them away.
   * - rented_share_used: this player is on a rented-server network, and the share of the game's hosting such traffic gets is used. Zaisma's page tells them to turn off their VPN or sign in. Everyone else plays on.
   * - hosting_paused: the game's hosting on Zaisma is paused this month (its free allowance, or its developer's budget or credit, is used); new rooms open again when the month resets (UTC) or its developer adds credit, and a running match takes no new players and ends within the hour.
   * - account_needed: the player is a guest, and the game needs a Zaisma account for multiplayer or the whole game.
   * - game_not_open_to_player: the account is younger than the game's minimum age (set on the dashboard); the game never learns its age.
   * - game_unavailable: the game can't be played right now.
   * - bad_pass: the player pass wasn't accepted (the SDK gets a new one and tries once more).
   * - bad_player_token: off Zaisma, your own server didn't take the playerToken ({@link setUpOffZaisma}); the game gets the player a new one.
   * - bad_origin: the connection didn't come from the game's own page.
   * - too_big: a message over 16 KB, or joinData over 4 KB.
   * - too_fast: more messages than the room takes (about 30 a second).
   * - bad_message, no_hello, not_allowed: a message the room couldn't read or use, didn't expect, or doesn't allow from this player.
   * - busy: the room couldn't take the player right now; try again soon.
   * - room_not_running: the room isn't running, like one with nobody playing to watch, one a move named that isn't there, or one
   *   Zaisma named (a link, a room list, a friend's room) that ended or was never opened.
   * - blocked_player_here: quickJoin's first try at a room with someone the player blocked; quickJoin tries the others first, and you won't see it.
   * - other_version: the room runs another version of the game. On its Zaisma page the game reloads at the room's version and joins it, and you won't see it; you see it outside Zaisma, through a tester link, or when that version is no longer kept.
   * - spectators_full: the room takes no more spectators (its game server's maximumSpectatorCount, 0 when it takes none).
   * - already_playing: a player in the room tried to watch it too.
   * - spectator_cannot_send: a spectator tried to send to the room ({@link Room.send}, {@link Room.sendBytes}).
   * - send_queue_full: the SDK's own: more than 60 reliable sends waited while the room wasn't reachable, so the oldest were dropped. Send less while connectionStatus isn't open, or use latest_only for updates that replace each other.
   * - chat_not_allowed, chat_empty, chat_too_long, chat_too_fast: {@link Room.chat} refused (they reject its promise, not the "error" event).
   * - chat_not_here: the room's server doesn't take chat.
   * - microphone_refused, voice_not_allowed, voice_unavailable: {@link RoomVoice.join} refused (they reject its promise); after joining, the "error" event says when voice stopped.
   * - voice_not_here: the room's server doesn't take voice.
   * - voice_ticket_required, voice_ticket_refused: on your own server, voice's join needs a ticket your server signed, for this player and game, not expired.
   *
   * More codes may come within v1: handle one you don't know like an error you can show (its message).
   *
   * More values may come; treat an unknown one as "request_failed".
   */
  type RoomErrorCode =
    | "room_full"
    | "room_closed"
    | "ended"
    | "kept_out"
    | "refused"
    | "hosting_paused"
    | "rented_share_used"
    | "account_needed"
    | "game_not_open_to_player"
    | "game_unavailable"
    | "bad_pass"
    | "bad_player_token"
    | "bad_origin"
    | "too_big"
    | "too_fast"
    | "bad_message"
    | "no_hello"
    | "not_allowed"
    | "busy"
    | "room_not_running"
    | "blocked_player_here"
    | "other_version"
    | "spectators_full"
    | "already_playing"
    | "spectator_cannot_send"
    | "send_queue_full"
    | "chat_not_here"
    | "chat_not_allowed"
    | "chat_empty"
    | "chat_too_long"
    | "chat_too_fast"
    | "voice_not_here"
    | "microphone_refused"
    | "voice_not_allowed"
    | "voice_unavailable"
    | "voice_ticket_required"
    | "voice_ticket_refused";

  /**
   * The codes a request's errors have ({@link Server.request}), from Zaisma or the Node runner alike:
   * - bad_request: not plain JSON with the player's pass.
   * - too_big: a request over 16 KB.
   * - bad_pass: the player pass wasn't accepted (the SDK gets a new one and tries once more).
   * - bad_player_token: off Zaisma, your own server didn't take the playerToken ({@link setUpOffZaisma}); the game gets the player a new one.
   * - account_needed: the player is a guest, and the game needs a Zaisma account for multiplayer or the whole game.
   * - game_not_open_to_player: the account is younger than the game's minimum age (set on the dashboard); the game never learns its age.
   * - game_unavailable: the game can't be played right now.
   * - no_request_handler: the game's server has no onRequest.
   * - game_server_error: onRequest threw, answered something that isn't plain JSON or over 1 MB, or took over 10 seconds.
   * - rented_share_used: this player is on a rented-server network, and the share of the game's hosting such traffic gets is used. Zaisma's page tells them to turn off their VPN or sign in. Everyone else plays on.
   * - hosting_paused: the game's hosting on Zaisma is paused this month; requests work again when the month resets (UTC) or its developer adds credit.
   * - slow_down: too many requests from this address; try again in a minute.
   * - bad_origin: the request didn't come from the game's own page.
   * - busy: Zaisma couldn't answer right now; try again soon.
   *
   * More values may come; treat an unknown one as "request_failed".
   */
  type RequestErrorCode =
    | "bad_request"
    | "too_big"
    | "bad_pass"
    | "bad_player_token"
    | "account_needed"
    | "game_not_open_to_player"
    | "game_unavailable"
    | "no_request_handler"
    | "game_server_error"
    | "hosting_paused"
    | "rented_share_used"
    | "slow_down"
    | "bad_origin"
    | "busy";

  /**
   * The codes the SDK's errors have: a room's ({@link RoomErrorCode}), and:
   * - unchecked: no player pass, so no online play: Cloudflare's check on Play didn't answer (the browser's shields, like Brave's, or a
   *   blocker extension, or a network that blocks Cloudflare), or the game isn't played on its zaisma.com page (its files opened at their
   *   own address, or framed by another site). The player turns shields off for zaisma.com and reloads; test online play with
   *   `npx @zaisma/cli play-locally`, which needs no check.
   * - no_online_play_in_preview: no player pass, because the game is a preview of a version players don't have yet, or a tester link to
   *   one, so a test build never reaches live rooms. Test online play with `npx @zaisma/cli play-locally`, or publish the version and play
   *   it through a tester link: on a private game of its own, if players shouldn't have it yet.
   * - unknown_option, unknown_event: a call the SDK doesn't take; the message lists what it does.
   * - bad_game_view: {@link Page.setGameView} was given something other than true or false.
   * - slow_down: too many calls; try again in a minute.
   * - zaisma_rooms_not_used: the game doesn't use Zaisma rooms.
   * - bad_report: a report whose reason isn't a {@link ReportReason}, or whose player ID isn't one.
   * - report_not_sent: the player closed Zaisma's report sheet, which {@link Room.report} opened, without sending it.
   * - feedback_not_sent: the player closed Zaisma's feedback sheet, which {@link Page.openFeedback} opened, without sending it.
   * - feedback_not_opened: {@link Page.openFeedback} was called without the player's own press just before it, so nothing opened.
   * - bad_game_context: a gameContext that isn't up to 8 short facts ({@link FeedbackContext}).
   * - bad_origin: the call didn't come from the game's own page.
   * - not_on_zaisma: the game is played off Zaisma, so it has no player passes, sign-in or room lists; joinRoom and server.request need {@link setUpOffZaisma} and a serverUrl.
   * - bad_game_slug: {@link setUpOffZaisma}'s gameSlug isn't a game slug: 1 to 40 lowercase letters, digits or hyphens.
   * - sign_in_declined: the player chose Not now when the game asked them to sign in ({@link player.signIn}) or showed the "Keep your progress" card ({@link player.offerAccount}).
   * - account_offer_too_soon: the "Keep your progress" card already showed this visit, or the player chose Not now in the last 3 days ({@link player.offerAccount}).
   * - cloud_saves_off: the game has cloud saves off, so it has no saves on players' accounts ({@link saves}).
   * - cloud_saves_not_here: cloud saves don't work where the game is played: a tester link, or a Zaisma without accounts. Save in the browser as usual.
   * - bad_save_copy_id: not a save copy ID; they come from {@link Saves.listCopies}, like "save_copy_k2v9q4x7m1p3w8r5t6y0".
   * - no_save_copy: the player has no earlier version with that ID in this game.
   * - bad_room_code: not a room code, which is six characters like "K7Q2MX", from 2 to 9 and A to Z without I or O.
   * - bad_server_url: a serverUrl that isn't a full wss://, ws://, https:// or http:// address ({@link Friends.setRoom} takes only wss:// and https://).
   * - unlisted_server: {@link Friends.setRoom} named a server that isn't one of the game's own servers (own_server_urls).
   * - connection_closed: the connection to the room closed before it let the player in; the message says why.
   * - bad_bytes: {@link Room.sendBytes} was given something other than an ArrayBuffer or a typed array.
   * - bad_send_option: a send's delivery or latestKey isn't one it takes; latest_only needs a latestKey.
   * - bad_delay: {@link Room.smoothedState}'s delayMs isn't from 0 to 1000.
   * - bad_region: a region that isn't a continent code ({@link Region}).
   * - bad_voice_call: room.voice.setSpeakerVolume or setSpeakerPan was given a player ID, volume or position that isn't one.
   * - bad_typing: {@link Room.setTyping} was given something other than true or false.
   * - bad_idle_timeout: an idleTimeoutSec that isn't from 30 to 86400.
   * - bad_transport: a transport that isn't "websocket" or "webtransport".
   * - request_failed: Zaisma didn't answer (no connection, or a problem on Zaisma's side); try again.
   * - no_game: {@link Items.buy} named a game that isn't open to play here.
   * - chat_stopped, chat_not_allowed, chat_empty, chat_too_long, chat_too_fast, chat_not_here: {@link Room.chat} didn't send ({@link ChatErrorCode}).
   * - no_player, bad_player_id: Zaisma.player.getProfile() and the like were given a guest's or deleted account's ID, or something that isn't a player ID.
   * - unknown_link, bad_link_path, bad_link_query, bad_own_site_url: {@link Links.open} named no link the game has, or gave a path, query or ownSiteUrl it doesn't take.
   * - needs_player_tap: a call that opens something (a link, the buy sheet, sign-in) wasn't made from the player's own tap or key press.
   * - bad_milestone_name: {@link Milestones.reach} was given a name that isn't lowercase letters, digits and underscores.
   * - bad_item_name, no_item, not_for_sale, bad_item_count, bad_game_account_id, bad_owned_count: {@link Items} was given an item name that isn't one, an item the game doesn't have or doesn't sell, or a count or game account ID it doesn't take; set_item lists the game's items.
   * - stripe_not_connected, stripe_cannot_take_payments: the game sells through Stripe, but the developer's Stripe account isn't connected or can't take payments yet (connect_stripe_account, then finish setting it up on Stripe).
   * - bad_purchase_id, no_purchase, already_handled, handled_by_server: {@link Items.markHandled} was given something that isn't a purchase ID, a purchase that isn't this player's or isn't paid, one another tab or device already marked, or one the game server marks (purchase_delivery isn't "game").
   * - bad_avatar_item_name, bad_avatar_item, no_avatar_item, page_grants_off: {@link AvatarItems} was given something that isn't an avatar item's name or an item to show, a name the game has no avatar item by, or an item whose page grants are off (set_avatar_item's page_grants_enabled).
   * - bad_achievement_name, no_achievement, page_awards_off: {@link Achievements.award} was given something that isn't an achievement's name, a name the game has no achievement by, or one whose page awards are off (set_achievement's page_awards_enabled).
   * - And a request's ({@link RequestErrorCode}).
   *
   * More values may come; treat an unknown one as "request_failed".
   */
  type ErrorCode =
    | RoomErrorCode
    | RequestErrorCode
    | "report_not_sent"
    | "feedback_not_sent"
    | "feedback_not_opened"
    | "bad_game_context"
    | "chat_stopped"
    | "chat_not_allowed"
    | "chat_empty"
    | "chat_too_long"
    | "chat_too_fast"
    | "chat_not_here"
    | "unchecked"
    | "no_online_play_in_preview"
    | "unknown_option"
    | "bad_game_view"
    | "bad_player_settings"
    | "unknown_event"
    | "slow_down"
    | "zaisma_rooms_not_used"
    | "bad_report"
    | "bad_origin"
    | "not_on_zaisma"
    | "bad_game_slug"
    | "sign_in_declined"
    | "account_offer_too_soon"
    | "cloud_saves_off"
    | "cloud_saves_not_here"
    | "bad_save_copy_id"
    | "no_save_copy"
    | "no_player"
    | "bad_player_id"
    | "bad_room_code"
    | "bad_bytes"
    | "bad_send_option"
    | "bad_delay"
    | "bad_region"
    | "bad_voice_call"
    | "bad_typing"
    | "bad_idle_timeout"
    | "bad_transport"
    | "bad_server_url"
    | "unlisted_server"
    | "unknown_link"
    | "bad_link_path"
    | "bad_milestone_name"
    | "bad_item_name"
    | "bad_purchase_id"
    | "no_purchase"
    | "already_handled"
    | "handled_by_server"
    | "bad_achievement_name"
    | "no_achievement"
    | "page_awards_off"
    | "bad_avatar_item_name"
    | "bad_avatar_item"
    | "no_avatar_item"
    | "page_grants_off"
    | "bad_link_query"
    | "bad_own_site_url"
    | "needs_player_tap"
    | "no_game"
    | "no_item"
    | "not_for_sale"
    | "stripe_not_connected"
    | "stripe_cannot_take_payments"
    | "bad_item_count"
    | "bad_game_account_id"
    | "bad_owned_count"
    | "connection_closed"
    | "request_failed";

  /**
   * An error from the SDK: its code says what went wrong, for the game to branch on, and its message
   * says it in one sentence, with what to fix.
   *
   * @example
   * try { room = await Zaisma.joinRoom(); }
   * catch (error) {
   *   switch (error.code) {
   *     case "room_full": showRoomFull(); break;
   *     default: showError(error.message);   // codes only grow within v1, so keep a default
   *   }
   * }
   */
  interface SdkError extends Error {
    code: ErrorCode;
    /**
     * The code's page, `https://zaisma.com/developers/errors/<code>`, like the developer API's errors' help_url: what it
     * means, its causes and what to do. Show it to the developer, never to players.
     */
    helpUrl: string;
  }

  /**
   * What {@link invite} did: "opened" Zaisma's Share on a Zaisma page, or "failed" when the page couldn't
   * open it; elsewhere "shared" from the share sheet, "copied" the link, "cancelled" the share sheet, or
   * "failed" to do either. More values may come; treat an unknown one as "failed".
   */
  type InviteStatus = "opened" | "shared" | "copied" | "cancelled" | "failed";

  /** What {@link checkChat} found. */
  interface ChatCheck {
    /** Whether it can be sent. */
    isAllowed: boolean;
    /** Why not, null when it's allowed ({@link ChatCheckReason}). */
    reason: ChatCheckReason | null;
    /** The words to show the sender when it's stopped (never about age or the other player); null when it's allowed. */
    message: string | null;
    /** Whether it swears. Zaisma allows swearing; block it yourself if your game doesn't. */
    hasSwearing: boolean;
    /** Whether it has a slur. Zaisma allows it too; your game and its moderators decide. */
    hasSlur: boolean;
    /** The text tidied up: hidden characters and extra spaces gone, line breaks kept (empty when it's too_long). */
    text: string;
  }

  /**
   * Why {@link checkChat} stopped a message: "contact_details" (a link, handle, email, phone number or
   * contact app in any disguise, or moving to another app or meeting up), "personal_details" (where
   * someone lives, their school, their full name, photos), "sexual" or "too_long" (over 2000 characters).
   * "slur" and "unchecked" are v1's and no longer given: slurs are flagged (hasSlur), and what the AI can't
   * look at goes after the rules. The game server's ChatCheckReason has two more, "chat_paused" and
   * "not_allowed_to_chat", which only a room can give. More values may come; treat an unknown one as a
   * stop: show message.
   */
  type ChatCheckReason = "contact_details" | "personal_details" | "slur" | "sexual" | "unchecked" | "too_long";

  /** What happened, in a player report. Zaisma looks at real_life_threat (a threat that reaches past the game: their real details, finding them, a plan), personal_details (sharing someone's), following_after_block and sexual (behavior); harassment, cheating and other go to the game's developer. */
  type ReportReason = "real_life_threat" | "personal_details" | "following_after_block" | "sexual" | "harassment" | "cheating" | "wrong_age" | "under_13" | "other";

  /** Zaisma's answer to a report. */
  interface ReportAnswer {
    isReported: true;
  }

  /** The game's listed rooms ({@link Rooms.list}). */
  interface RoomList {
    /** Rooms with space first (the player's country, then region, then the busiest), then full and closed ones. Up to 50, in the region asked for. */
    rooms: ListedRoom[];
    /** Everyone playing in the game's rooms everywhere, unlisted rooms too (for "playing now"). */
    playingPlayerCount: number;
    /** The game's rooms with someone playing, everywhere, unlisted ones too. */
    playingRoomCount: number;
    /** Listed rooms that are closed to new players, everywhere. */
    listedClosedRoomCount: number;
    /** Listed rooms a player could join right now, everywhere. */
    listedJoinableRoomCount: number;
    /** Listed rooms taking players, full ones too, in the region and with the labels asked for: the ones listed plus the ones past them (moreOpenRoomCount). */
    matchingOpenRoomCount: number;
    /** The regions with listed rooms, busiest first, for a region filter, like { region: "EU", regionName: "Europe", roomCount: 12, playerCount: 48 }. */
    regions: { region: Region; regionName: string; roomCount: number; playerCount: number }[];
    /** The region the rooms are filtered to, or null for everywhere. */
    region: Region | null;
    /** Open rooms in that region past the ones listed. */
    moreOpenRoomCount: number;
    /** Labels worth filtering by: ones several rooms have, with a handful of values. */
    filters: { label: string; values: string[] }[];
  }

  /** A room in a room list. Never who's in it. */
  interface ListedRoom {
    roomCode: string;
    /** Players in the match, not counting players who walked away. */
    playerCount: number;
    /** Seats held for players coming back or on their way: a room has space while playerCount + heldSeatCount < maximumPlayerCount. */
    heldSeatCount: number;
    maximumPlayerCount: number;
    /** Spectators watching the room. */
    spectatorCount: number;
    /** Spectators the room takes (its game server's maximumSpectatorCount): 0 when nobody can watch. Room to watch while spectatorCount < maximumSpectatorCount, full or closed rooms too. */
    maximumSpectatorCount: number;
    /** false: closed, so only players who were in it can come back. */
    isOpen: boolean;
    /**
     * Where the room runs: the country its first player connected from, and its region (a continent),
     * like { countryCode: "DE", countryName: "Germany", region: "EU" }; null when unknown.
     */
    location: { countryCode: string; countryName: string; region: Region | null } | null;
    /** In the same region as the player asking. */
    isNear: boolean;
    /**
     * About how long a message takes to reach the room and come back, in ms, measured from this player to the
     * part of Zaisma's network the room runs in (three pings, once a session for each part). Null when it
     * isn't measured: a room that just opened, or one so far away that the list didn't wait for it (the next one has it).
     */
    expectedPingDurationMs: number | null;
    /** The room's name, or null. */
    name: string | null;
    /** The room's labels. */
    labels: Record<string, string>;
    /** Kept by the game server (room.setKept): a world that stays listed with nobody in it, like a server waiting for players. */
    isKept: boolean;
    /** The room's link on Zaisma, to join it or pass it on. */
    inviteUrl: string;
  }
}

interface Window {
  /** The Zaisma SDK: see the Zaisma namespace. */
  Zaisma: typeof Zaisma;
}
