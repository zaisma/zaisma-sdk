# @zaisma/wardrobe

Clothes for the [default body](../body): three outfits with hats, a backpack, a sword and a shield. Every part goes with every other and with any other part made to the character standard: a jacket lies over a hoodie, trousers tuck into boots, a close shirt goes into trousers, plates sit over cloth, hair fits under hats and a backpack's straps lie on whatever is worn. All of it follows the boy's and the girl's figure.

```
npx @zaisma/cli pieces add @zaisma/wardrobe
```

```js
import { createBody } from "./pieces/@zaisma/body/index.js";

const wardrobe = (partFolder) => `./pieces/@zaisma/wardrobe/parts/${partFolder}/part.json`;
const body = await createBody({ outfitPartUrls: ["street-hoodie", "street-hood", "street-trousers", "street-shoes"].map(wardrobe) });
await body.addPart(wardrobe("street-jacket"));   // put on over what's worn
await body.addPart(wardrobe("knight-sword"));
body.removePart("street_jacket");                // taken off, by the part's name
```

## Street

| Folder | Kind | What it is |
| --- | --- | --- |
| `street-backpack` | accessory | A mustard canvas backpack with a dark brown base. |
| `street-cap` | hat | A purple baseball cap with an off-white brim. |
| `street-hood` | accessory | The hoodie's hood, lying on the shoulders. |
| `street-hoodie` | top | A pale hoodie with drawstrings, worn alone or under a jacket. |
| `street-jacket` | top | An open bomber jacket with ribbed cuffs and hem and a pale zip. |
| `street-shoes` | shoes | White and navy high-top shoes. |
| `street-trousers` | bottom | Loose cargo trousers with ribbed cuffs and a pocket on each thigh. |

## Adventurer

| Folder | Kind | What it is |
| --- | --- | --- |
| `adventurer-belt` | accessory | A wide belt with a pouch, and a strap across the chest. |
| `adventurer-boots` | shoes | Tall leather boots with folded cuffs. |
| `adventurer-bracers` | accessory | Leather bracers. |
| `adventurer-buckles` | accessory | Steel buckles for the belt and the strap. |
| `adventurer-cloak` | accessory | A green hooded cape. |
| `adventurer-skirt` | bottom | The tunic's skirt, split in front. |
| `adventurer-trousers` | bottom | Charcoal trousers, worn tucked into boots. |
| `adventurer-tunic` | top | A tan short-sleeved tunic with cream edges. |

## Knight

| Folder | Kind | What it is |
| --- | --- | --- |
| `knight-cuirass` | top | A steel chest plate with a collar, a belt and the plates hanging from it. |
| `knight-gauntlets` | accessory | Steel forearm and hand plates. |
| `knight-helmet` | hat | A steel helmet with a raised visor and cheek guards, its face open. |
| `knight-leg-plates` | shoes | Steel knee and shin plates and steel boots. |
| `knight-padded-top` | top | A fitted dark padded top, worn under armor. |
| `knight-padded-trousers` | bottom | Fitted dark padded trousers, worn under armor. |
| `knight-shield` | accessory | A heater shield quartered in blue and steel, on the left forearm. |
| `knight-shoulder-plates` | accessory | A pair of big rounded steel shoulder plates. |
| `knight-sword` | accessory | A ridged steel sword with a curved guard and a blue stone in its pommel, in the right hand. |

The hood goes with the hoodie; the buckles with the belt. `street-backpack` hangs on the chest, so it goes with any top; leave out the cloak and the hood when wearing it.

MIT licensed.
