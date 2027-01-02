# Your first bubble
about: A lamp over the sea that grows with your voice, built shape by shape.
group: Make your own
updated: 2027-01-02
first: a text editor or the [bubble maker](../../hub/make/bubble/). You see it move in the maker. In Paddock itself you need the next version, and voice set up as in [Using Paddock](../start/#talk-instead-of-typing).

The bubble is what you look at while you talk with an agent. You will make Night swim: a lamp over two waves. The lamp grows while you speak and the water rises. While the agent works, the lamp turns into a line that goes round.

## 1. Make the folder
```sh
mkdir ~/night-swim
```

## 2. Draw it
The bubble is a circle with a radius of 1, and `[0, 0]` is its middle. The first number goes to the right, the second down. The first layer is at the back.

```json night-swim.json
{
  "bubble": 1,
  "back": "raise",
  "layers": [
    { "shape": "circle", "at": [0, -0.35], "r": 0.22, "fill": "warn",
      "in": ["waits", "hears", "speaks"],
      "move": { "scale": [{ "by": "level", "times": 0.6 }] } },

    { "shape": "path", "points": [[-0.18, -0.35], [0.18, -0.35]], "open": true, "line": "text", "width": 0.06,
      "in": ["works"],
      "move": { "turn": [{ "by": "time", "times": 120 }] } },

    { "shape": "water", "at": [0, 0.15], "fill": "accent",
      "waves": [{ "high": 0.05, "long": 1.6, "speed": 0.3 }],
      "move": { "y": [{ "by": "level", "times": -0.35 }] } },

    { "shape": "water", "at": [0, 0.4], "fill": "#2f6f8f",
      "waves": [{ "high": 0.06, "long": 1.1, "speed": -0.25 }],
      "move": { "y": [{ "by": "level", "times": -0.2 }] } }
  ]
}
```

## 3. Read what it does
- The lamp is a circle. Its `move` says: make it bigger by 0.6 times how loud the voice is. `in` keeps it away while the agent works.
- The line is there only while the agent works. It turns 120 degrees each second.
- The water in front rises by 0.35 when it is loud. Up is a smaller number, so `times` is below 0.
- The second wave has a colour of its own, `#2f6f8f`, and runs the other way, because its `speed` is below 0.

`water` keeps level by itself when the phone is tilted.

## 4. See it move
Open the [bubble maker](../../hub/make/bubble/), press **Open a file** and choose `night-swim.json`. There you can:

- make it loud and quiet
- tilt it, and look at it from above and below
- switch between waiting, hearing, working and speaking

The maker also says what is missing, for example that nothing is drawn while it works.

## 5. Say what it is
```json paddock.json
{
  "paddock": 1,
  "type": "bubble",
  "id": "night-swim",
  "name": "Night swim",
  "version": "1.0.0",
  "about": "A lamp over the sea. It grows while you speak, and the water rises.",
  "file": "night-swim.json",
  "licence": "MIT",
  "tags": ["water", "calm"]
}
```

## 6. Add it to Paddock
1. Open **Settings**, **Look**, **Paddock Hub**, then **Installed**.
2. Under **Install your own**, type `~/night-swim`, choose the device and press **Install**.
3. Press **Use**, and talk.

> Note: Muted and “not ready” are drawn by Paddock itself, over any bubble. You needn’t draw them, and can’t hide them.

## Next
- [Share it on the Hub](../sharing/)
- [The bubble file](../bubbles/), with every shape and movement
