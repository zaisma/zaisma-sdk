// This piece's statement, piece.json, as a module for its own code to read. "zaisma pieces check --fix" writes it: never edit it.
export default {
  "statement_version_number": 1,
  "name": "@zaisma/body",
  "piece_version": "1.1.1",
  "kind": "foundation",
  "standard": "@zaisma/standard",
  "summary": "The default body on the Zaisma skeleton, for three.js: a low-poly fighter with a face laid on, hair and other parts fitted to it, body shapes and every standard animation; with the character standard (regions, shells, landmarks) that parts are made to. Or put your own character on the skeleton and keep the animations.",
  "license": "MIT",
  "entry_path": "index.js",
  "server_entry_path": null,
  "file_paths": [
    "index.js",
    "index.d.ts",
    "piece.json.js",
    "standard.js",
    "standard.d.ts",
    "standard-maths.js",
    "standard-data.js",
    "standard.json",
    "body.glb",
    "skin-mask.png",
    "paint-layout.json",
    "paint-template.png",
    "parts/fighter-hair/part.json",
    "parts/fighter-hair/hair.glb",
    "faces/face-01.png",
    "faces/face-02.png",
    "faces/face-03.png",
    "faces/face-04.png",
    "faces/face-05.png",
    "faces/face-06.png",
    "faces/face-07.png",
    "faces/face-08.png",
    "faces/face-09.png",
    "faces/face-10.png",
    "faces/face-11.png",
    "faces/face-12.png",
    "faces/face-13.png",
    "faces/face-14.png",
    "faces/face-15.png",
    "faces/face-16.png",
    "README.md",
    "LICENSE.txt"
  ],
  "server_file_paths": [],
  "needs": [
    {
      "name": "@zaisma/skeleton",
      "version_range": "^1.1.0",
      "kind": "piece"
    },
    {
      "name": "@zaisma/piece",
      "version_range": "^1.0.0",
      "kind": "piece"
    },
    {
      "name": "three",
      "version_range": ">=0.160.0 <1.0.0",
      "kind": "library"
    }
  ],
  "settings": [
    {
      "name": "skin_color",
      "value_kind": "color",
      "default_value": "#e7aa79",
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The skin's colour. The body's own shading stays; clothes painted on it don't change."
    },
    {
      "name": "hair_color",
      "value_kind": "color",
      "default_value": "#231c1a",
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The colour of the hair, and of any part that takes the hair's colour."
    },
    {
      "name": "face_name",
      "value_kind": "choice",
      "default_value": "face_01",
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": [
        "none",
        "face_01",
        "face_02",
        "face_03",
        "face_04",
        "face_05",
        "face_06",
        "face_07",
        "face_08",
        "face_09",
        "face_10",
        "face_11",
        "face_12",
        "face_13",
        "face_14",
        "face_15",
        "face_16"
      ],
      "summary": "Which of the body's faces is laid on the head, or none for a bare face."
    },
    {
      "name": "face_pop_pct",
      "value_kind": "number",
      "default_value": 35,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much of the face stays as bright as drawn whatever the light: 0 is lit like the skin, 100 is never shaded."
    },
    {
      "name": "shape_tall_pct",
      "value_kind": "number",
      "default_value": 0,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much of the tall body shape the body takes, from 0 (none) to 100 (all of it): longer legs, a longer trunk and longer arms."
    },
    {
      "name": "shape_small_pct",
      "value_kind": "number",
      "default_value": 0,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much of the small body shape the body takes, from 0 (none) to 100 (all of it): smaller all over, the head a little less so: a child beside the default body."
    },
    {
      "name": "shape_bulky_pct",
      "value_kind": "number",
      "default_value": 0,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much of the bulky body shape the body takes, from 0 (none) to 100 (all of it): a broader trunk and shoulders, thicker arms and legs."
    },
    {
      "name": "shape_slim_pct",
      "value_kind": "number",
      "default_value": 0,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much of the slim body shape the body takes, from 0 (none) to 100 (all of it): a narrower trunk, thinner arms and legs."
    },
    {
      "name": "shape_big_head_pct",
      "value_kind": "number",
      "default_value": 0,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much of the big head body shape the body takes, from 0 (none) to 100 (all of it): a bigger head on the same body."
    },
    {
      "name": "cross_fade_duration_sec",
      "value_kind": "number",
      "default_value": 0.15,
      "minimum_number": 0,
      "maximum_number": 2,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How long one animation takes to blend into the next, unless a call says otherwise."
    },
    {
      "name": "shadows_enabled",
      "value_kind": "boolean",
      "default_value": true,
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": null,
      "summary": "Whether the body and its parts cast shadows."
    }
  ],
  "hooks": [
    {
      "name": "animation_started",
      "hook_kind": "event",
      "summary": "Told when an animation starts playing, with its name."
    },
    {
      "name": "animation_finished",
      "hook_kind": "event",
      "summary": "Told when an animation that doesn't loop reaches its end, with its name."
    }
  ]
};
