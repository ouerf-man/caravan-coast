# Caravan Coast

An original hex-tile trading game for private rooms of 2 to 8 players. Create a room, share the link, and play with friends on a phone or a computer. You don't need an account.

## Play

```
npm install
npm start          # http://localhost:3000
```

Open the page, enter a name and tap **Create a private room**. Then tap **Share invite link** and send it to your friends. The host chooses the map and settings and starts the game. If a seat is empty, you can fill it with a bot.

## The game

You're founding settlements on an island off a North African coast.

| Thing | What it does |
| --- | --- |
| Cedar, Clay, Wool, Dates, Salt | The five resources. Each tile produces one of them when its number is rolled. |
| Dunes | Desert tile that produces nothing. The Corsair starts here. |
| Trail | Costs Cedar + Clay. Connects your pieces. |
| Village | Costs Cedar + Clay + Wool + Dates. Worth 1 point. Must be at least 2 corners away from any other building. |
| Kasbah | Costs 2 Dates + 3 Salt. Upgrades a village. Worth 2 points and produces double. |
| Scroll | Costs Wool + Dates + Salt. You draw a random card from the scroll deck. |
| Corsair | Moves when someone rolls 7 or plays a Guard. It blocks the tile it sits on and steals a card. |
| Ports | 3:1 for any resource, or 2:1 for a specific one. The bank trades 4:1. |

**Scrolls:** Guard (moves the Corsair), Caravan Route (2 free trails), Harvest Festival (take any 2 resources), Merchant's Decree (every player hands you all of one resource) and Monument (1 hidden point). You can play one scroll per turn, but not the turn you bought it.

**Bonuses (2 points each):** Grand Caravan goes to whoever has the longest continuous trail, with at least 5. Strongest Guard goes to whoever has played the most Guards, with at least 3.

**With 5 or more players,** each other player gets a build-only phase after every turn. Trading is not allowed in that phase.

## Maps

All maps are free to play.

| Map | Tiles | Best for |
| --- | --- | --- |
| Classic Isle | 19 | 3-4 players |
| Large Isle | 30 | 5-6 players |
| Grand Isle | 44 | 7-8 players |
| Oasis Ring | 34, with a lake in the middle | 3-6 players |
| Twin Bays | 28 | 3-5 players |
| Long Coast | 29 | 4-6 players |

Every game shuffles the tiles and the number tokens. 6s and 8s never sit next to each other.

## Room settings

- Points to win: 8 to 15
- Turn timer: off, 60 s, 90 s, 2 min or 3 min. When time runs out, the game makes a safe move for you.
- Dice: random, or a balanced deck with all 36 outcomes, reshuffled as it runs low
- Discard limit when a 7 is rolled
- Friendly Corsair: it won't target players with 2 points or fewer
- Dice history chart: tap the dice to see it

If someone disconnects, they can reload the page to get back into their seat. The host can also let a bot play the empty seat until they return.

## Code

- `server/board.js`: map shapes (ASCII art), tile and number shuffling, port placement
- `server/game.js`: the rules engine. The server checks every action.
- `server/bot.js`: the bots, also used when the turn timer runs out
- `server/index.js`: HTTP and WebSocket server for rooms
- `public/`: the browser client. Every name players see is in the `TEXT` object at the top of `app.js`.

Tests:

```
npm test                 # rule checks + 168 simulated bot games on every map and player count
node test/e2e.js         # browser test: 2 phone players + a bot (needs Playwright)
```

## Deploy

The app is a single Node process with no database. Any host that supports WebSockets will run it, for example Render (`render.yaml` is included), Railway or Fly.io. Rooms live in memory and are cleared after 6 hours of inactivity.
