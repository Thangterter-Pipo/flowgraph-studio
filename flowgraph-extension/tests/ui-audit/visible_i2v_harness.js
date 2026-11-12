(() => {
  // src/ui/studio/capabilities.ts
  var capabilityRegistry = {
    prompt: {
      maturity: "LOCAL_UTILITY",
      label: "LOCAL",
      experimental: false,
      summary: "Local workflow prompt input."
    },
    gemini: {
      maturity: "LOCAL_UTILITY",
      label: "AI",
      experimental: false,
      summary: "Prompt enhancement through the Gemini adapter."
    },
    uploadImage: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Google Flow image upload using imageBytes.",
      evidence: "\xA76.1 Image Upload"
    },
    t2i: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Text-to-Image via flowMedia:batchGenerateImages.",
      evidence: "\xA77.1 Text-to-Image"
    },
    t2v: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Text-to-Video via Flow UI VIDEO mode + poll. Includes Veo 3.1 Lite and Omni 1.2 Flash model profiles.",
      evidence: "\xA78.1 / \xA78.7 Text-to-Video (3 fresh live runs)"
    },
    i2v: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Image-to-Video with startImage.mediaId.",
      evidence: "\xA78.2 Image-to-Video"
    },
    interpolation: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Start + End frame interpolation using mediaId references.",
      evidence: "\xA78.3 Start + End Interpolation (Live Runs 1 & 2 verified 2026-09-05)"
    },
    reference: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Reference-image video generation with referenceImages[].mediaId.",
      evidence: "\xA78.4 Reference Images Video"
    },
    extend: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Extend/Edit Video with videoInput.mediaId.",
      evidence: "\xA78.5 Video Extension & Edit"
    },
    imageTransform: {
      maturity: "RUNTIME_PARTIAL",
      label: "EXPERIMENTAL",
      experimental: true,
      summary: "Image transform/crop shape partially verified; successful end-to-end artifact path is not closed.",
      evidence: "\xA77.2 Image Transform"
    },
    imageUpscale: {
      maturity: "RUNTIME_PARTIAL",
      label: "EXPERIMENTAL",
      experimental: true,
      summary: "Image Upscale (2K/4K) executor wired with exact upstream IMAGE MediaRef; live attempted, blocked by provider security boundary (reCAPTCHA).",
      evidence: "\xA77.3 Image Upsample 2K/4K (FG-1205)"
    },
    videoUpscale: {
      maturity: "RUNTIME_PARTIAL",
      label: "EXPERIMENTAL",
      experimental: true,
      summary: "Video Upscale (1080p/4K) executor wired with exact upstream VIDEO MediaRef; live attempted, blocked by provider security boundary (reCAPTCHA).",
      evidence: "\xA78.6 Video Upsample (FG-1205)"
    },
    videoLastFrame: {
      maturity: "RUNTIME_PARTIAL",
      label: "EXPERIMENTAL",
      experimental: true,
      summary: "Decode last displayed video frame, upload real JPEG to the active project; live CORS/provider verification pending."
    },
    videoConcat: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Stitch / Timeline executor stitches multiple video clips into a single continuous video with transition control (crossfade / cut).",
      evidence: "Client-side WebCodecs/Canvas2D Stitcher"
    },
    cancelGeneration: {
      maturity: "RUNTIME_PARTIAL",
      label: "EXPERIMENTAL",
      experimental: true,
      summary: "cancelGeneration accepts mediaId but current runtime attempts return FAILED_PRECONDITION.",
      evidence: "\xA714 Cancel Generation"
    },
    likenessCheck: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Checks whether the current account is eligible for likeness features.",
      evidence: "\xA710.1 Likeness Eligibility"
    },
    likenessList: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Lists user likeness records with optional populated images.",
      evidence: "\xA710.2 List User Likenesses"
    },
    characterAssign: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Assigns project media to a Character image slot using flow:copyProjectMedia.",
      evidence: "\xA710.3 Assign Image to Character Slot"
    },
    characterCreate: {
      maturity: "RUNTIME_LOCAL",
      label: "LOCAL",
      experimental: false,
      summary: "Local Character DNA entity creation and consistency template lock.",
      evidence: "\xA710.4 Character DNA Card, Face Ref + DNA Spec, 3-tier locked identity (Local runtime abstraction)."
    },
    creationAgent: {
      maturity: "RUNTIME_PARTIAL",
      label: "EXPERIMENTAL",
      experimental: true,
      summary: "Creation Agent SSE endpoint is documented, but it is not required for the stable MVP execution path.",
      evidence: "\xA717 Creation Agent SSE"
    },
    download: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Chrome downloads bridge with verified artifact path.",
      evidence: "\xA711 Media Delivery & Downloads"
    },
    mediaInput: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Injects existing project media reference into workflow graph; live verified.",
      evidence: "\xA712.1 Media Input (FG-1206 Live 2026-09-05)"
    },
    imageInput: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Injects existing project image reference into workflow graph; live verified.",
      evidence: "\xA712.2 Image Input (FG-1206 Live 2026-09-05)"
    },
    videoInput: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Injects existing project video reference into workflow graph; live verified.",
      evidence: "\xA712.3 Video Input (FG-1206 Live 2026-09-05)"
    },
    audioInput: {
      maturity: "COMING_SOON",
      label: "COMING SOON",
      experimental: true,
      summary: "Audio input placeholder only. No verified Flow audio ingest/executor contract is available yet."
    },
    preview: {
      maturity: "RUNTIME_VERIFIED",
      label: "VERIFIED",
      experimental: false,
      summary: "Inspects and passes through upstream media reference with preview metadata; live verified.",
      evidence: "\xA712.4 Preview (FG-1206 Live 2026-09-05)"
    },
    condition: {
      maturity: "LOCAL_UTILITY",
      label: "LOCAL",
      experimental: true,
      summary: "Local workflow branching concept; not a Google Flow API."
    },
    delay: {
      maturity: "LOCAL_UTILITY",
      label: "LOCAL",
      experimental: false,
      summary: "Local workflow delay utility."
    },
    note: {
      maturity: "LOCAL_UTILITY",
      label: "LOCAL",
      experimental: false,
      summary: "Local workflow annotation node."
    },
    storyboardSplit: {
      maturity: "RUNTIME_LOCAL",
      label: "LOCAL",
      experimental: false,
      summary: "Ph\xE2n t\xE1ch \u1EA3nh l\u01B0\u1EDBi c\u1EEDu cung (3x3 / 2x2 Storyboard Grid) th\xE0nh t\u1EEBng Shot ri\xEAng bi\u1EC7t."
    },
    sceneGroup: {
      maturity: "RUNTIME_LOCAL",
      label: "GROUP",
      experimental: false,
      summary: "Group Container t\u1ED5 ch\u1EE9c v\xE0 \u0111i\u1EC1u ph\u1ED1i c\xE1c c\u1EE5m ph\xE2n c\u1EA3nh."
    }
  };
  function capabilityFor(kind) {
    return capabilityRegistry[kind] ?? {
      maturity: "LOCAL_UTILITY",
      label: "LOCAL",
      experimental: false,
      summary: "Local workflow capability."
    };
  }
  var runtimeCapabilityMatrix = [
    { kind: "prompt", runtime: "RUNTIME_VERIFIED", executor: true, adapter: false, note: "Local text output." },
    { kind: "t2i", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "Real Flow UI generation (CDP text insert + trusted Generate click); live Runs 1-7." },
    { kind: "i2v", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "Exact upstream IMAGE mediaId selected in the Flow gallery, then UI generate; live Runs 1-7." },
    { kind: "download", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "Trusted tile click + Fetch-intercepted signed URL + chrome.downloads; live Runs 1-7 (mp4 on disk)." },
    { kind: "mediaInput", runtime: "RUNTIME_VERIFIED", executor: true, adapter: false, note: "Injects existing project media reference into workflow graph; live verified." },
    { kind: "imageInput", runtime: "RUNTIME_VERIFIED", executor: true, adapter: false, note: "Injects existing project image reference into workflow graph; live verified." },
    { kind: "videoInput", runtime: "RUNTIME_VERIFIED", executor: true, adapter: false, note: "Injects existing project video reference into workflow graph; live verified." },
    { kind: "audioInput", runtime: "COMING_SOON", executor: false, adapter: false, note: "Disabled placeholder only. No verified audio input executor/provider contract." },
    { kind: "preview", runtime: "RUNTIME_VERIFIED", executor: true, adapter: false, note: "Inspects and passes through upstream media reference with preview metadata; live verified." },
    { kind: "t2v", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "Flow UI VIDEO mode + poll; 3 fresh live runs." },
    { kind: "extend", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "Extend Forward and Edit Video executor + UI binding; live Runs 1 & 2 verified 2026-09-05." },
    { kind: "interpolation", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "Start + End Frame interpolation executor + UI binding; live Runs 1 & 2 verified 2026-09-05." },
    { kind: "reference", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "Ordered Reference Images video executor + UI binding; live Runs 1 & 2 verified 2026-09-05." },
    { kind: "videoUpscale", runtime: "RUNTIME_PARTIAL", executor: true, adapter: true, note: "Video upscale executor (1080p/4K) wired; live verification pending. RPC alias remains kind=upscale." },
    { kind: "videoLastFrame", runtime: "RUNTIME_PARTIAL", executor: true, adapter: true, note: "Browser final-frame extraction and Flow image upload, mock-tested only; live verification pending." },
    { kind: "videoConcat", runtime: "RUNTIME_VERIFIED", executor: true, adapter: false, note: "Client-side WebCodecs / Canvas 2D stitcher." },
    { kind: "uploadImage", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "UploadImageExecutor uploads the dropped local image via flow/uploadImage and outputs a real MediaRef." },
    { kind: "imageTransform", runtime: "RUNTIME_PARTIAL", executor: false, adapter: false, note: "Provider shape partially verified (HTTP 400 on incomplete payload)." },
    { kind: "imageUpscale", runtime: "RUNTIME_PARTIAL", executor: true, adapter: true, note: "Image upscale executor (2K/4K) wired; live verification pending." },
    { kind: "cancelGeneration", runtime: "RUNTIME_PARTIAL", executor: false, adapter: true, note: "cancelGeneration verified shape; FAILED_PRECONDITION on terminal media." },
    { kind: "gemini", runtime: "RUNTIME_VERIFIED", executor: true, adapter: true, note: "Gemini enhance connected to Gateway cx/gpt-5.6-luna." },
    { kind: "likenessCheck", runtime: "UI_ONLY", executor: false, adapter: false, note: "Eligibility API verified; no executor in V1." },
    { kind: "likenessList", runtime: "UI_ONLY", executor: false, adapter: false, note: "List API verified; no executor in V1." },
    { kind: "characterAssign", runtime: "UI_ONLY", executor: false, adapter: false, note: "copyProjectMedia verified; no executor in V1." },
    { kind: "characterCreate", runtime: "RUNTIME_LOCAL", executor: true, adapter: false, note: "Local Character DNA entity creation with template lock (local abstraction)." },
    { kind: "creationAgent", runtime: "UI_ONLY", executor: false, adapter: false, note: "SSE endpoint documented; not in V1 path." },
    { kind: "condition", runtime: "UI_ONLY", executor: false, adapter: false, note: "Local branch concept (Phase 13)." },
    { kind: "delay", runtime: "UI_ONLY", executor: false, adapter: false, note: "Local utility (Phase 13)." },
    { kind: "note", runtime: "UI_ONLY", executor: false, adapter: false, note: "Local annotation." },
    { kind: "storyboardSplit", runtime: "RUNTIME_LOCAL", executor: true, adapter: false, note: "T\u1EF1 \u0111\u1ED9ng c\u1EAFt l\u01B0\u1EDBi Storyboard 3x3 th\xE0nh 9 shot images \u0111\u1ED9c l\u1EADp." },
    { kind: "sceneGroup", runtime: "RUNTIME_LOCAL", executor: true, adapter: false, note: "Group container t\u1ED5 ch\u1EE9c v\xE0 qu\u1EA3n l\xFD ph\xE2n c\u1EA3nh." }
  ];

  // src/ui/studio/normalized_registry.json
  var normalized_registry_default = {
    GEM_PIX_2: {
      usageKey: "GEM_PIX_2",
      family: "nano_banana_pro",
      familyName: "\u{1F34C} Nano Banana Pro",
      kind: "image",
      durationSeconds: null,
      aspectRatios: [
        "SQUARE",
        "PORTRAIT",
        "LANDSCAPE",
        "PORTRAIT_3_4",
        "LANDSCAPE_4_3",
        "PORTRAIT",
        "LANDSCAPE"
      ],
      requirements: [
        [
          "IMAGE_REQUIREMENT_TEXT"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_CHARACTERS"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_CHARACTERS",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ]
      ],
      maxImageRefs: 10,
      maxAudioRefs: null,
      maxCharacters: 10,
      maxVideoDuration: null,
      generationTimeSeconds: 40,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 0
        },
        SERVICE_TIER_ENTRY: {
          cost: 0
        }
      },
      outputsAudio: null,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    NARWHAL: {
      usageKey: "NARWHAL",
      family: "narwhal_display",
      familyName: "\u{1F34C} Nano Banana 2",
      kind: "image",
      durationSeconds: null,
      aspectRatios: [
        "SQUARE",
        "PORTRAIT",
        "LANDSCAPE",
        "PORTRAIT_3_4",
        "LANDSCAPE_4_3",
        "PORTRAIT",
        "LANDSCAPE"
      ],
      requirements: [
        [
          "IMAGE_REQUIREMENT_TEXT"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_CHARACTERS"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_CHARACTERS",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ]
      ],
      maxImageRefs: 10,
      maxAudioRefs: null,
      maxCharacters: 10,
      maxVideoDuration: null,
      generationTimeSeconds: 30,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 0
        },
        SERVICE_TIER_ENTRY: {
          cost: 0
        }
      },
      outputsAudio: null,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    HARBOR_SEAL: {
      usageKey: "HARBOR_SEAL",
      family: "harbor_seal",
      familyName: "\u{1F34C} Nano Banana 2 Lite",
      kind: "image",
      durationSeconds: null,
      aspectRatios: [
        "SQUARE",
        "PORTRAIT",
        "LANDSCAPE",
        "PORTRAIT_3_4",
        "LANDSCAPE_4_3",
        "PORTRAIT",
        "LANDSCAPE"
      ],
      requirements: [
        [
          "IMAGE_REQUIREMENT_TEXT"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_CHARACTERS"
        ],
        [
          "IMAGE_REQUIREMENT_TEXT",
          "IMAGE_REQUIREMENT_REFERENCES",
          "IMAGE_REQUIREMENT_CHARACTERS",
          "IMAGE_REQUIREMENT_BASE_IMAGE"
        ]
      ],
      maxImageRefs: 10,
      maxAudioRefs: null,
      maxCharacters: 10,
      maxVideoDuration: null,
      generationTimeSeconds: 40,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 0
        },
        SERVICE_TIER_ENTRY: {
          cost: 0
        }
      },
      outputsAudio: null,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    GEM_PIX_2_UPSAMPLE_2K: {
      usageKey: "GEM_PIX_2_UPSAMPLE_2K",
      family: "upsample_2k",
      familyName: "2K",
      kind: "image",
      durationSeconds: null,
      aspectRatios: [
        "SQUARE",
        "PORTRAIT",
        "LANDSCAPE",
        "PORTRAIT_3_4",
        "LANDSCAPE_4_3",
        "PORTRAIT",
        "LANDSCAPE"
      ],
      requirements: [
        [
          "UPSAMPLE_IMAGE_RESOLUTION2K"
        ]
      ],
      maxImageRefs: 0,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 20,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 0
        },
        SERVICE_TIER_ENTRY: {
          cost: 0
        }
      },
      outputsAudio: null,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    GEM_PIX_2_UPSAMPLE_4K: {
      usageKey: "GEM_PIX_2_UPSAMPLE_4K",
      family: "upsample_4k",
      familyName: "4k",
      kind: "image",
      durationSeconds: null,
      aspectRatios: [
        "SQUARE",
        "PORTRAIT",
        "LANDSCAPE",
        "PORTRAIT_3_4",
        "LANDSCAPE_4_3",
        "PORTRAIT",
        "LANDSCAPE"
      ],
      requirements: [
        [
          "UPSAMPLE_IMAGE_RESOLUTION4K"
        ]
      ],
      maxImageRefs: 0,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 30,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: null,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_t2v_4s: {
      usageKey: "abra_t2v_4s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 7
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 7
        },
        SERVICE_TIER_ENTRY: {
          cost: 7
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_t2v_6s: {
      usageKey: "abra_t2v_6s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 10
        },
        SERVICE_TIER_ENTRY: {
          cost: 10
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_t2v_8s: {
      usageKey: "abra_t2v_8s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 12
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 12
        },
        SERVICE_TIER_ENTRY: {
          cost: 12
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_t2v_10s: {
      usageKey: "abra_t2v_10s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 10,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 15
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 15
        },
        SERVICE_TIER_ENTRY: {
          cost: 15
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_r2v_4s: {
      usageKey: "abra_r2v_4s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 5,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 7
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 7
        },
        SERVICE_TIER_ENTRY: {
          cost: 7
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_r2v_6s: {
      usageKey: "abra_r2v_6s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 5,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 10
        },
        SERVICE_TIER_ENTRY: {
          cost: 10
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_r2v_8s: {
      usageKey: "abra_r2v_8s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 5,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 12
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 12
        },
        SERVICE_TIER_ENTRY: {
          cost: 12
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_r2v_10s: {
      usageKey: "abra_r2v_10s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 10,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 5,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 15
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 15
        },
        SERVICE_TIER_ENTRY: {
          cost: 15
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_edit: {
      usageKey: "abra_edit",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: null,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS",
          "VIDEO_REQUIREMENT_VIDEO_EDIT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 3,
      maxCharacters: 3,
      maxVideoDuration: 10,
      generationTimeSeconds: 160,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 20
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_i2v_4s: {
      usageKey: "abra_i2v_4s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 7
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 7
        },
        SERVICE_TIER_ENTRY: {
          cost: 7
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_i2v_6s: {
      usageKey: "abra_i2v_6s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 10
        },
        SERVICE_TIER_ENTRY: {
          cost: 10
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_i2v_8s: {
      usageKey: "abra_i2v_8s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 12
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 12
        },
        SERVICE_TIER_ENTRY: {
          cost: 12
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    abra_i2v_10s: {
      usageKey: "abra_i2v_10s",
      family: "abra",
      familyName: "Omni Flash",
      kind: "video",
      durationSeconds: 10,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 15
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 15
        },
        SERVICE_TIER_ENTRY: {
          cost: 15
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_lite: {
      usageKey: "veo_3_1_t2v_lite",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 10
        },
        SERVICE_TIER_ENTRY: {
          cost: 10
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_lite: {
      usageKey: "veo_3_1_i2v_lite",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 10
        },
        SERVICE_TIER_ENTRY: {
          cost: 10
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_r2v_lite: {
      usageKey: "veo_3_1_r2v_lite",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 1,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 10
        },
        SERVICE_TIER_ENTRY: {
          cost: 10
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_interpolation_lite: {
      usageKey: "veo_3_1_interpolation_lite",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 10
        },
        SERVICE_TIER_ENTRY: {
          cost: 10
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_extension_lite: {
      usageKey: "veo_3_1_extension_lite",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_EXTENSION"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: 8,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 10
        },
        SERVICE_TIER_ENTRY: {
          cost: 10
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_lite_4s: {
      usageKey: "veo_3_1_t2v_lite_4s",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_lite_4s: {
      usageKey: "veo_3_1_i2v_s_lite_4s",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_lite_4s_fl: {
      usageKey: "veo_3_1_i2v_s_lite_4s_fl",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_lite_6s: {
      usageKey: "veo_3_1_t2v_lite_6s",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_lite_6s: {
      usageKey: "veo_3_1_i2v_s_lite_6s",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_lite_6s_fl: {
      usageKey: "veo_3_1_i2v_s_lite_6s_fl",
      family: "veo_3_1_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 5
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_fast: {
      usageKey: "veo_3_1_t2v_fast",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 100,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_fast_ultra: {
      usageKey: "veo_3_1_t2v_fast_ultra",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 100,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_fast_portrait: {
      usageKey: "veo_3_1_t2v_fast_portrait",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 100,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_fast_portrait_ultra: {
      usageKey: "veo_3_1_t2v_fast_portrait_ultra",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 100,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_r2v_fast_landscape: {
      usageKey: "veo_3_1_r2v_fast_landscape",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 1,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 100,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_r2v_fast_landscape_ultra: {
      usageKey: "veo_3_1_r2v_fast_landscape_ultra",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 1,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 100,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_r2v_fast_portrait: {
      usageKey: "veo_3_1_r2v_fast_portrait",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 1,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 100,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_r2v_fast_portrait_ultra: {
      usageKey: "veo_3_1_r2v_fast_portrait_ultra",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 1,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 100,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast: {
      usageKey: "veo_3_1_i2v_s_fast",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 180,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_ultra: {
      usageKey: "veo_3_1_i2v_s_fast_ultra",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 180,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_portrait: {
      usageKey: "veo_3_1_i2v_s_fast_portrait",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 180,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_portrait_ultra: {
      usageKey: "veo_3_1_i2v_s_fast_portrait_ultra",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 180,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_fl: {
      usageKey: "veo_3_1_i2v_s_fast_fl",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 180,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_ultra_fl: {
      usageKey: "veo_3_1_i2v_s_fast_ultra_fl",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 180,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_portrait_fl: {
      usageKey: "veo_3_1_i2v_s_fast_portrait_fl",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 180,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_portrait_ultra_fl: {
      usageKey: "veo_3_1_i2v_s_fast_portrait_ultra_fl",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 180,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_extend_fast_landscape: {
      usageKey: "veo_3_1_extend_fast_landscape",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_EXTENSION"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: 8,
      generationTimeSeconds: 330,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_extend_fast_landscape_ultra: {
      usageKey: "veo_3_1_extend_fast_landscape_ultra",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_EXTENSION"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: 8,
      generationTimeSeconds: 330,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_extend_fast_portrait: {
      usageKey: "veo_3_1_extend_fast_portrait",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_EXTENSION"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: 8,
      generationTimeSeconds: 330,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 20
        },
        SERVICE_TIER_ENTRY: {
          cost: 20
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_extend_fast_portrait_ultra: {
      usageKey: "veo_3_1_extend_fast_portrait_ultra",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_EXTENSION"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: 8,
      generationTimeSeconds: 330,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_fast_4s: {
      usageKey: "veo_3_1_t2v_fast_4s",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_4s: {
      usageKey: "veo_3_1_i2v_s_fast_4s",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_4s_fl: {
      usageKey: "veo_3_1_i2v_s_fast_4s_fl",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_fast_6s: {
      usageKey: "veo_3_1_t2v_fast_6s",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 160,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_6s: {
      usageKey: "veo_3_1_i2v_s_fast_6s",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 160,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fast_6s_fl: {
      usageKey: "veo_3_1_i2v_s_fast_6s_fl",
      family: "veo_3_1_fast",
      familyName: "Veo 3.1 - Fast",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 160,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 10
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_portrait: {
      usageKey: "veo_3_1_t2v_portrait",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 100
        },
        SERVICE_TIER_ENTRY: {
          cost: 100
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v: {
      usageKey: "veo_3_1_t2v",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 100
        },
        SERVICE_TIER_ENTRY: {
          cost: 100
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_portrait: {
      usageKey: "veo_3_1_i2v_s_portrait",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 100
        },
        SERVICE_TIER_ENTRY: {
          cost: 100
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s: {
      usageKey: "veo_3_1_i2v_s",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 100
        },
        SERVICE_TIER_ENTRY: {
          cost: 100
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_fl: {
      usageKey: "veo_3_1_i2v_s_fl",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 100
        },
        SERVICE_TIER_ENTRY: {
          cost: 100
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_portrait_fl: {
      usageKey: "veo_3_1_i2v_s_portrait_fl",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 120,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 100
        },
        SERVICE_TIER_ENTRY: {
          cost: 100
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_extend_landscape: {
      usageKey: "veo_3_1_extend_landscape",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_EXTENSION"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: 8,
      generationTimeSeconds: 270,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 100
        },
        SERVICE_TIER_ENTRY: {
          cost: 100
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_extend_portrait: {
      usageKey: "veo_3_1_extend_portrait",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_EXTENSION"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: 8,
      generationTimeSeconds: 270,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 100
        },
        SERVICE_TIER_ENTRY: {
          cost: 100
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_quality_4s: {
      usageKey: "veo_3_1_t2v_quality_4s",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 210,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_quality_4s: {
      usageKey: "veo_3_1_i2v_s_quality_4s",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 210,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_quality_4s_fl: {
      usageKey: "veo_3_1_i2v_s_quality_4s_fl",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 210,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_quality_6s: {
      usageKey: "veo_3_1_t2v_quality_6s",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 260,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_quality_6s: {
      usageKey: "veo_3_1_i2v_s_quality_6s",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 260,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_quality_6s_fl: {
      usageKey: "veo_3_1_i2v_s_quality_6s_fl",
      family: "veo_3_1_quality",
      familyName: "Veo 3.1 - Quality",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 260,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 100
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_lite_low_priority: {
      usageKey: "veo_3_1_t2v_lite_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_lite_low_priority: {
      usageKey: "veo_3_1_i2v_lite_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_r2v_lite_low_priority: {
      usageKey: "veo_3_1_r2v_lite_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE",
          "VIDEO_REQUIREMENT_CHARACTERS"
        ],
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_REFERENCES",
          "VIDEO_REQUIREMENT_AUDIO_REFERENCE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: 1,
      maxCharacters: 3,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_interpolation_lite_low_priority: {
      usageKey: "veo_3_1_interpolation_lite_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_extension_lite_low_priority: {
      usageKey: "veo_3_1_extension_lite_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 8,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_EXTENSION"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: 8,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_lite_4s_low_priority: {
      usageKey: "veo_3_1_t2v_lite_4s_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_lite_4s_low_priority: {
      usageKey: "veo_3_1_i2v_s_lite_4s_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_lite_4s_fl_low_priority: {
      usageKey: "veo_3_1_i2v_s_lite_4s_fl_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 4,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_t2v_lite_6s_low_priority: {
      usageKey: "veo_3_1_t2v_lite_6s_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_lite_6s_low_priority: {
      usageKey: "veo_3_1_i2v_s_lite_6s_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_i2v_s_lite_6s_fl_low_priority: {
      usageKey: "veo_3_1_i2v_s_lite_6s_fl_low_priority",
      family: "veo_3_1_lite_low_priority",
      familyName: "Veo 3.1 - Lite [Lower Priority]",
      kind: "video",
      durationSeconds: 6,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_TEXT",
          "VIDEO_REQUIREMENT_START_IMAGE",
          "VIDEO_REQUIREMENT_END_IMAGE"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 110,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_upsampler_1080p: {
      usageKey: "veo_3_1_upsampler_1080p",
      family: "veo_3_1_upsampler_1080p",
      familyName: "Veo 3.1 - Upsampler 1080P",
      kind: "video",
      durationSeconds: 60,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_UPSAMPLE1080"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 330,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 0
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: 0
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    },
    veo_3_1_upsampler_4k: {
      usageKey: "veo_3_1_upsampler_4k",
      family: "veo_3_1_upsampler_4k",
      familyName: "Veo 3.1 - Upsampler 4K",
      kind: "video",
      durationSeconds: 60,
      aspectRatios: [
        "LANDSCAPE",
        "PORTRAIT"
      ],
      requirements: [
        [
          "VIDEO_REQUIREMENT_UPSAMPLE4K"
        ]
      ],
      maxImageRefs: null,
      maxAudioRefs: null,
      maxCharacters: null,
      maxVideoDuration: null,
      generationTimeSeconds: 330,
      creditMapping: {
        SERVICE_TIER_ADVANCED: {
          cost: 50
        },
        SERVICE_TIER_INTERMEDIATE: {
          cost: "UNAVAILABLE"
        },
        SERVICE_TIER_ENTRY: {
          cost: "UNAVAILABLE"
        }
      },
      outputsAudio: true,
      deprecated: false,
      status: "MODEL_AVAILABLE"
    }
  };

  // src/ui/studio/flowModelRegistry.ts
  var registry = normalized_registry_default;
  function canonicalFamilyName(value) {
    const normalized = value.replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
    if (/^Omni(?: 1\.[12])? Flash$/i.test(normalized)) return "Omni 1.2 Flash";
    const veo = normalized.match(/^Veo\s*3\.1\s*-?\s*(Lite|Fast|Quality)$/i);
    if (veo) return "Veo 3.1 - Lite";
    return normalized;
  }
  function classifyModel(model) {
    const req = new Set(model.requirements.flat());
    if ([...req].some((item) => item.includes("UPSAMPLE"))) return "upsample";
    if (model.kind === "image") return "image-gen";
    if (req.has("VIDEO_REQUIREMENT_VIDEO_EDIT")) return "edit";
    if (req.has("VIDEO_REQUIREMENT_EXTENSION")) return "extend";
    if (req.has("VIDEO_REQUIREMENT_REFERENCES")) return "r2v";
    if (req.has("VIDEO_REQUIREMENT_START_IMAGE") && req.has("VIDEO_REQUIREMENT_END_IMAGE")) return "interpolation";
    if (req.has("VIDEO_REQUIREMENT_START_IMAGE")) return "i2v";
    return "t2v";
  }
  var registryVariants = Object.values(registry).filter((model) => !model.deprecated && model.status === "MODEL_AVAILABLE").map((model) => ({
    usageKey: model.usageKey,
    familyId: model.family,
    familyName: canonicalFamilyName(model.familyName),
    kind: model.kind,
    mode: classifyModel(model),
    durationSeconds: model.durationSeconds,
    aspectRatios: [...new Set(model.aspectRatios)],
    creditMapping: Object.fromEntries(
      Object.entries(model.creditMapping).map(([tier, value]) => [tier, value?.cost ?? "UNAVAILABLE"])
    ),
    outputsAudio: Boolean(model.outputsAudio),
    source: "registry-2026-08-27"
  }));
  var omniDurations = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  var runtimeOverlays = [
    ...omniDurations.map((s) => ({
      usageKey: `veo_omni_flash_${s}s`,
      familyId: "omni_1_2_flash",
      familyName: "Omni 1.2 Flash",
      kind: "video",
      mode: "t2v",
      durationSeconds: s,
      aspectRatios: ["LANDSCAPE", "PORTRAIT"],
      creditMapping: {
        SERVICE_TIER_ENTRY: Math.max(5, Math.round(s * 1.5)),
        SERVICE_TIER_INTERMEDIATE: Math.max(5, Math.round(s * 1.5)),
        SERVICE_TIER_ADVANCED: Math.max(5, Math.round(s * 1.5))
      },
      outputsAudio: true,
      source: "runtime-overlay-2026-08-30"
    })),
    // The same Abra image-backed profile drives both the direct I2V node and
    // the Start/End Frame interpolation node. Previously only interpolation was
    // registered, making every Omni 1.2 Flash I2V canvas run fail preflight.
    ...omniDurations.flatMap((s) => ["i2v", "interpolation"].map((mode) => ({
      usageKey: `abra_i2v_${s}s`,
      familyId: "omni_1_2_flash",
      familyName: "Omni 1.2 Flash",
      kind: "video",
      mode,
      durationSeconds: s,
      aspectRatios: ["LANDSCAPE", "PORTRAIT"],
      creditMapping: {
        SERVICE_TIER_ENTRY: Math.max(5, Math.round(s * 1.5)),
        SERVICE_TIER_INTERMEDIATE: Math.max(5, Math.round(s * 1.5)),
        SERVICE_TIER_ADVANCED: Math.max(5, Math.round(s * 1.5))
      },
      outputsAudio: true,
      source: "runtime-overlay-2026-08-30"
    }))),
    {
      usageKey: "veo_3_1_edit_lite",
      familyId: "veo_3_1_edit_lite",
      familyName: "Veo 3.1 - Lite",
      kind: "video",
      mode: "edit",
      durationSeconds: null,
      aspectRatios: ["LANDSCAPE"],
      creditMapping: {
        SERVICE_TIER_INTERMEDIATE: 20
      },
      outputsAudio: true,
      source: "runtime-overlay-2026-08-30"
    }
  ];
  var flowModelVariants = [...registryVariants, ...runtimeOverlays];
  function modeForNode(kind, config) {
    if (kind === "t2i" || kind === "characterCreate") return "image-gen";
    if (kind === "imageUpscale" || kind === "videoUpscale") return "upsample";
    if (kind === "t2v") return "t2v";
    if (kind === "i2v") return "i2v";
    if (kind === "reference") return "r2v";
    if (kind === "interpolation") return "interpolation";
    if (kind === "extend") return config?.mode === "Edit Video" ? "edit" : "extend";
    return void 0;
  }
  function kindForNode(kind) {
    if (kind === "t2i" || kind === "characterCreate" || kind === "imageUpscale") return "image";
    if (["t2v", "i2v", "reference", "interpolation", "extend", "videoUpscale"].includes(kind)) return "video";
    return void 0;
  }
  function tierAvailable(variant, tier) {
    return variant.creditMapping[tier] !== "UNAVAILABLE" && variant.creditMapping[tier] !== void 0;
  }
  function variantsForNode(kind, config) {
    const mode = modeForNode(kind, config);
    const modelKind = kindForNode(kind);
    if (!mode || !modelKind) return [];
    const tier = config.serviceTier ?? "SERVICE_TIER_INTERMEDIATE";
    return flowModelVariants.filter((variant) => variant.mode === mode && variant.kind === modelKind && tierAvailable(variant, tier));
  }
  function modelFamilyOptions(kind, config) {
    const modelKind = kindForNode(kind);
    if (modelKind === "video") {
      const list = ["Omni 1.2 Flash", "Veo 3.1 - Lite"];
      if (config.serviceTier === "SERVICE_TIER_ADVANCED") {
        list.push("Veo 3.1 - Lite [Lower Priority]");
      }
      return list;
    }
    return [...new Set(
      variantsForNode(kind, config).map((variant) => variant.familyName)
    )];
  }
  function secondsFromLabel(value) {
    const match = value?.match(/\d+/);
    return match ? Number(match[0]) : void 0;
  }
  function durationOptions(kind, config) {
    const family = config.model;
    if (!family || /Omni/i.test(family)) {
      return [
        "3 seconds",
        "4 seconds",
        "5 seconds",
        "6 seconds",
        "7 seconds",
        "8 seconds",
        "9 seconds",
        "10 seconds",
        "11 seconds",
        "12 seconds",
        "13 seconds",
        "14 seconds",
        "15 seconds"
      ];
    }
    const values = variantsForNode(kind, config).filter((variant) => !family || variant.familyName === family).map((variant) => variant.durationSeconds).filter((value) => typeof value === "number");
    const result = [...new Set(values)].sort((a, b) => a - b).map((value) => `${value} seconds`);
    return result.length ? result : ["5 seconds", "8 seconds"];
  }
  function videoResolutionOptions(kind, config) {
    const mode = modeForNode(kind, config);
    if (!mode || kindForNode(kind) !== "video" || mode === "upsample") return [];
    const family = (config.model ?? "").toLowerCase();
    if (/veo\s*3\.1/.test(family)) return ["720p"];
    return ["720p", "360p"];
  }
  var aspectLabels = {
    LANDSCAPE: "16:9 (Landscape)",
    PORTRAIT: "9:16 (Portrait)",
    SQUARE: "1:1 (Square)",
    PORTRAIT_3_4: "3:4 (Portrait)",
    LANDSCAPE_4_3: "4:3 (Landscape)"
  };
  function aspectCode(label) {
    if (!label) return void 0;
    const match = label.match(/\d+:\d+/)?.[0];
    if (match) {
      if (match === "16:9") return "LANDSCAPE";
      if (match === "9:16") return "PORTRAIT";
      if (match === "1:1") return "SQUARE";
      if (match === "3:4") return "PORTRAIT_3_4";
      if (match === "4:3") return "LANDSCAPE_4_3";
    }
    return Object.entries(aspectLabels).find(([, display]) => display === label)?.[0];
  }
  function aspectRatioOptions(kind, config) {
    const family = config.model;
    const seconds = secondsFromLabel(config.duration);
    const variants = variantsForNode(kind, config).filter((variant) => {
      if (family && variant.familyName !== family) return false;
      if (seconds !== void 0 && variant.durationSeconds !== null && variant.durationSeconds !== seconds) return false;
      return true;
    });
    const ratios = [...new Set(variants.flatMap((variant) => variant.aspectRatios))];
    return ratios.map((ratio) => aspectLabels[ratio] ?? ratio);
  }
  function resolveVariant(kind, config) {
    const candidates = variantsForNode(kind, config);
    const family = config.model;
    const seconds = secondsFromLabel(config.duration);
    const aspect = aspectCode(config.aspectRatio);
    return candidates.find((variant) => {
      if (family && variant.familyName !== family) return false;
      if (seconds !== void 0 && variant.durationSeconds !== null && variant.durationSeconds !== seconds) return false;
      if (aspect && variant.aspectRatios.length && !variant.aspectRatios.includes(aspect)) return false;
      return true;
    });
  }
  function deriveRegistryConfig(kind, config) {
    const next = { ...config };
    const families = modelFamilyOptions(kind, next);
    if (families.length && !families.includes(next.model)) next.model = families[0];
    const durations = durationOptions(kind, next);
    if (durations.length && !durations.includes(next.duration)) next.duration = durations[0];
    const ratios = aspectRatioOptions(kind, next);
    const currentRatioShort = next.aspectRatio?.match(/\d+:\d+/)?.[0] ?? next.aspectRatio;
    const isMatch = ratios.some((r) => (r.match(/\d+:\d+/)?.[0] ?? r) === currentRatioShort);
    if (ratios.length && !isMatch) {
      next.aspectRatio = ratios[0];
    }
    const resolutions = videoResolutionOptions(kind, next);
    if (resolutions.length && !resolutions.includes(next.resolution)) {
      next.resolution = resolutions[0];
    }
    const variant = resolveVariant(kind, next);
    if (variant) {
      const tier = next.serviceTier ?? "SERVICE_TIER_INTERMEDIATE";
      const cost = variant.creditMapping[tier];
      next.usageKey = variant.usageKey;
      next.estimatedCredits = typeof cost === "number" ? `${cost} credits` : "Unavailable";
      next.nativeAudio = variant.outputsAudio ? "Enabled" : "Not declared";
      next.registrySource = variant.source === "runtime-overlay-2026-08-30" ? "Runtime verified 2026-08-30" : "Registry snapshot 2026-08-27";
    }
    return next;
  }

  // src/ui/studio/model.ts
  var allPaletteSpecs = [
    {
      kind: "prompt",
      title: "Prompt",
      subtitle: "Create text prompts",
      tone: "purple",
      group: "Generative",
      config: { prompt: "A futuristic sports car driving on a wet neon-lit street at night, cinematic, ultra realistic." }
    },
    {
      kind: "gemini",
      title: "Gemini Enhance",
      subtitle: "Enhance with Gemini",
      tone: "purple",
      group: "Generative",
      config: { model: "Gemini 2.5 Pro", style: "Cinematic" }
    },
    {
      kind: "t2i",
      title: "Text to Image",
      subtitle: "Generate images with Google Flow",
      tone: "blue",
      group: "Generative",
      preview: "image",
      config: {
        model: "\u{1F34C} Nano Banana 2",
        serviceTier: "SERVICE_TIER_INTERMEDIATE",
        aspectRatio: "16:9",
        batchCount: "1",
        costCredits: "0",
        promptSource: "Input"
      }
    },
    {
      kind: "imageSelect",
      title: "Select Image",
      subtitle: "Choose one image from a batch",
      tone: "blue",
      group: "Image",
      preview: "image",
      config: { index: "0" }
    },
    {
      kind: "uploadImage",
      title: "Upload Image",
      subtitle: "Upload PNG/JPEG to Flow",
      tone: "blue",
      group: "Image",
      preview: "image",
      config: { source: "Local File", inputFormat: "PNG / JPEG", output: "Image MediaRef" }
    },
    {
      kind: "imageTransform",
      title: "Image Transform",
      subtitle: "Crop / transform image",
      tone: "blue",
      group: "Image",
      preview: "image",
      experimental: true,
      config: { transform: "Crop", aspectRatio: "16:9 (Landscape)", mediaSource: "Input MediaRef" }
    },
    {
      kind: "imageUpscale",
      title: "Image Upscale",
      subtitle: "Upsample image to 2K / 4K",
      tone: "blue",
      group: "Image",
      preview: "image",
      experimental: true,
      config: { model: "2K", serviceTier: "SERVICE_TIER_INTERMEDIATE", targetResolution: "2K", mediaSource: "Input MediaRef" }
    },
    {
      kind: "storyboardSplit",
      title: "Storyboard 9-Grid",
      subtitle: "T\xE1ch l\u01B0\u1EDBi c\u1EEDu cung th\xE0nh 9 shots",
      tone: "blue",
      group: "Image",
      preview: "image",
      config: { gridFormat: "3x3", cleanBorders: "true" }
    },
    {
      kind: "t2v",
      title: "Text to Video",
      subtitle: "Veo 3.1 / Omni 1.1 Flash",
      tone: "green",
      group: "Video",
      preview: "video",
      isNew: true,
      config: {
        model: "Omni 1.1 Flash",
        serviceTier: "SERVICE_TIER_INTERMEDIATE",
        aspectRatio: "16:9 (Landscape)",
        duration: "10 seconds",
        resolution: "720p",
        frameRate: "24 fps",
        nativeAudio: "Enabled",
        estimatedCredits: "15 credits"
      }
    },
    {
      kind: "i2v",
      title: "Image to Video",
      subtitle: "Animate image with Google Flow",
      tone: "green",
      group: "Video",
      preview: "video",
      config: {
        model: "Omni 1.1 Flash",
        mode: "Th\xE0nh ph\u1EA7n",
        serviceTier: "SERVICE_TIER_INTERMEDIATE",
        duration: "8 seconds",
        aspectRatio: "16:9",
        resolution: "720p",
        batchCount: "1",
        promptSource: "Input",
        startImage: "Input MediaRef"
      }
    },
    {
      kind: "extend",
      title: "Extend / Edit Video",
      subtitle: "Continue or edit video",
      tone: "green",
      group: "Video",
      preview: "video",
      config: { model: "Veo 3.1 - Lite", serviceTier: "SERVICE_TIER_INTERMEDIATE", mode: "Extend Forward", duration: "8 seconds", aspectRatio: "16:9 (Landscape)", frameRate: "24 fps", videoSource: "Input MediaRef" }
    },
    {
      kind: "interpolation",
      title: "Start - End Frame",
      subtitle: "Interpolate between two images",
      tone: "green",
      group: "Video",
      preview: "video",
      config: {
        model: "Omni 1.1 Flash",
        mode: "Khung h\xECnh",
        serviceTier: "SERVICE_TIER_INTERMEDIATE",
        duration: "8 seconds",
        aspectRatio: "16:9",
        resolution: "720p",
        batchCount: "1",
        startImage: "Input A",
        endImage: "Input B"
      }
    },
    {
      kind: "reference",
      title: "Reference Images Video",
      subtitle: "Generate video from references",
      tone: "green",
      group: "Video",
      preview: "video",
      config: { model: "Omni 1.1 Flash", serviceTier: "SERVICE_TIER_INTERMEDIATE", duration: "8 seconds", aspectRatio: "16:9 (Landscape)", usageType: "ASSET", references: "1+ Image MediaRefs" }
    },
    {
      kind: "videoUpscale",
      title: "Video Upscale",
      subtitle: "Upsample video to 1080p / 4K",
      tone: "green",
      group: "Video",
      preview: "video",
      experimental: true,
      config: { targetResolution: "1080p", model: "Veo 3.1 - Upsampler 1080P", serviceTier: "SERVICE_TIER_INTERMEDIATE", duration: "60 seconds", aspectRatio: "16:9 (Landscape)", estimatedCredits: "0 credits", videoSource: "Input MediaRef" }
    },
    {
      kind: "videoLastFrame",
      title: "Video Last Frame",
      subtitle: "Tr\xEDch frame cu\u1ED1i \u2192 Flow Image",
      tone: "blue",
      group: "Video",
      preview: "image",
      experimental: true,
      config: {}
    },
    {
      kind: "videoConcat",
      title: "Stitch / Timeline",
      subtitle: "Gh\xE9p nhi\u1EC1u clip th\xE0nh 1 video",
      tone: "green",
      group: "Video",
      preview: "video",
      config: { transition: "crossfade", transitionDuration: "0.5s", fps: "30" }
    },
    {
      kind: "cancelGeneration",
      title: "Cancel Generation",
      subtitle: "Attempt to cancel active media",
      tone: "orange",
      group: "Video",
      experimental: true,
      config: { mediaSource: "Active MediaRef", behavior: "Provider precondition applies" }
    },
    {
      kind: "likenessCheck",
      title: "Check Likeness Eligibility",
      subtitle: "Verify account eligibility",
      tone: "purple",
      group: "Character",
      config: { populateImage: "No", output: "Eligibility Boolean" }
    },
    {
      kind: "likenessList",
      title: "List User Likenesses",
      subtitle: "Load likeness records",
      tone: "purple",
      group: "Character",
      config: { populateImage: "Yes", output: "Likeness List" }
    },
    {
      kind: "characterAssign",
      title: "Assign Character Image",
      subtitle: "Copy media into character slot",
      tone: "blue",
      group: "Character",
      preview: "image",
      config: { characterId: "Select Character", imageReferenceIndex: "1", mediaSource: "Input MediaRef" }
    },
    {
      kind: "characterCreate",
      title: "Character Creation",
      subtitle: "Experimental character surface",
      tone: "orange",
      group: "Character",
      preview: "image",
      experimental: true,
      config: { displayName: "Character name", primaryMedia: "Input MediaRef", model: "\u{1F34C} Nano Banana 2", serviceTier: "SERVICE_TIER_INTERMEDIATE", aspectRatio: "1:1 (Square)" }
    },
    {
      kind: "creationAgent",
      title: "Creation Agent",
      subtitle: "Experimental SSE creative agent",
      tone: "purple",
      group: "Character",
      experimental: true,
      config: { mode: "streamChat", session: "Auto", input: "Prompt / context" }
    },
    {
      kind: "download",
      title: "Download",
      subtitle: "Export generated media",
      tone: "orange",
      group: "Utility",
      config: { format: "Original media", fileName: "flowgraph-output" }
    },
    {
      kind: "mediaInput",
      title: "Media Input",
      subtitle: "Inject existing project media",
      tone: "blue",
      group: "Utility",
      config: { mediaId: "", mediaType: "IMAGE", projectId: "" }
    },
    {
      kind: "imageInput",
      title: "Image Input",
      subtitle: "Local PNG/JPEG or Flow image",
      tone: "blue",
      group: "Utility",
      preview: "image",
      config: { mediaId: "", mediaType: "IMAGE", projectId: "" }
    },
    {
      kind: "videoInput",
      title: "Video Input",
      subtitle: "Existing Flow video",
      tone: "blue",
      group: "Utility",
      preview: "video",
      config: { mediaId: "", mediaType: "VIDEO", projectId: "" }
    },
    {
      kind: "preview",
      title: "Output Preview",
      subtitle: "Run Target",
      tone: "blue",
      group: "Utility",
      config: {}
    },
    {
      kind: "condition",
      title: "Condition",
      subtitle: "Add local branching logic",
      tone: "orange",
      group: "Utility",
      experimental: true,
      config: { conditionExpression: "status == success" }
    },
    {
      kind: "delay",
      title: "Delay",
      subtitle: "Wait before continuing",
      tone: "orange",
      group: "Utility",
      config: { delaySeconds: "5" }
    },
    {
      kind: "note",
      title: "Note",
      subtitle: "Annotate the workflow",
      tone: "purple",
      group: "Utility",
      config: { note: "Add workflow documentation here." }
    },
    {
      kind: "sceneGroup",
      title: "Scene Container",
      subtitle: "Gom nh\xF3m \u0111i\u1EC1u ph\u1ED1i ph\xE2n c\u1EA3nh",
      tone: "purple",
      group: "Utility",
      config: { sceneName: "Scene 1", description: "Ph\xE2n c\u1EA3nh \u0111i\u1EC7n \u1EA3nh" }
    }
  ];
  var runnableKinds = new Set(
    runtimeCapabilityMatrix.filter((row) => row.executor).map((row) => row.kind)
  );
  var HIDDEN_NEW_WORKFLOW_KINDS = /* @__PURE__ */ new Set(["uploadImage", "mediaInput"]);
  var palette = allPaletteSpecs.filter((spec) => {
    if (HIDDEN_NEW_WORKFLOW_KINDS.has(spec.kind)) return false;
    if (spec.paletteDisabled) return true;
    return runnableKinds.has(spec.kind);
  });
  function hydrateNodeData(spec, extra) {
    const capability = capabilityFor(spec.kind);
    const config = deriveRegistryConfig(spec.kind, { ...spec.config, ...extra?.config ?? {} });
    return {
      title: spec.title,
      kind: spec.kind,
      subtitle: spec.subtitle,
      tone: spec.tone,
      status: "idle",
      preview: spec.preview,
      experimental: spec.experimental ?? capability.experimental,
      maturity: capability.maturity,
      capabilityLabel: capability.label,
      capabilitySummary: capability.summary,
      evidence: capability.evidence,
      isNew: spec.isNew,
      ...extra,
      // Template/user overrides are merged with defaults and normalized through the
      // provider registry instead of replacing the canonical config wholesale.
      config
    };
  }
  function paletteSpecForKind(kind) {
    return allPaletteSpecs.find((item) => item.kind === kind);
  }
  var node = (id, kind, x, y, extra) => {
    const spec = paletteSpecForKind(kind);
    return {
      id,
      type: "flowNode",
      position: { x, y },
      data: hydrateNodeData(spec, extra)
    };
  };
  var initialNodes = [
    node("1", "prompt", 80, 140),
    node("2", "t2i", 380, 140, {
      config: {
        model: "\u{1F34C} Nano Banana 2",
        serviceTier: "SERVICE_TIER_INTERMEDIATE",
        aspectRatio: "16:9",
        batchCount: "1",
        costCredits: "0",
        promptSource: "Input"
      }
    }),
    node("3", "i2v", 740, 140, {
      config: {
        model: "Omni 1.1 Flash",
        mode: "Th\xE0nh ph\u1EA7n",
        serviceTier: "SERVICE_TIER_INTERMEDIATE",
        duration: "8 seconds",
        aspectRatio: "16:9",
        resolution: "720p",
        batchCount: "1",
        promptSource: "Input",
        startImage: "Input MediaRef"
      }
    }),
    node("4", "download", 1100, 140)
  ];

  // tests/browser/visible_i2v_project_workflow.ts
  var projectId = "a555f645-eb74-4abc-b2e4-6ddeaebffb60";
  var imageMediaId = "20be35f0-673e-4e43-a9cf-e02c3f2ab369";
  var nodes = [
    node("visible-prompt", "prompt", 80, 170, {
      config: { prompt: "Slow cinematic dolly across a ceramic cup on a wooden table in soft morning light, subtle natural movement, photorealistic." }
    }),
    node("visible-image-input", "imageInput", 80, 400, {
      title: "\u1EA2nh th\u1EADt \xB7 Image Input",
      config: { mediaId: imageMediaId, mediaType: "IMAGE", projectId }
    }),
    node("visible-image-to-video", "i2v", 460, 250, {
      title: "Omni I2V \xB7 Ch\u1EA1y th\u1EADt tr\xEAn Studio",
      config: {
        model: "Omni 1.2 Flash",
        duration: "3 seconds",
        resolution: "720p",
        aspectRatio: "16:9",
        serviceTier: "SERVICE_TIER_INTERMEDIATE",
        batchCount: "1"
      }
    }),
    node("visible-video-output", "download", 860, 260, {
      title: "Video \u0111\u1EA7u ra \xB7 Xem / T\u1EA3i xu\u1ED1ng",
      config: { format: "Original media", fileName: "visible-live-i2v" }
    })
  ];
  var edges = [
    { id: "live-edge-prompt-i2v", source: "visible-prompt", sourceHandle: "prompt", target: "visible-image-to-video", targetHandle: "prompt", style: { stroke: "#64748b" } },
    { id: "live-edge-image-i2v", source: "visible-image-input", sourceHandle: "image", target: "visible-image-to-video", targetHandle: "image", style: { stroke: "#64748b" } },
    { id: "live-edge-i2v-out", source: "visible-image-to-video", sourceHandle: "video", target: "visible-video-output", targetHandle: "media", style: { stroke: "#64748b" } }
  ];
  window.dispatchEvent(new CustomEvent("flowgraph:apply-workflow", { detail: { template: {
    id: "live-visible-i2v-verified-project",
    title: "E2E LIVE \u2014 Image Input \u2192 Omni I2V \u2192 Xu\u1EA5t video",
    category: "standard",
    description: "Studio canvas, real project media and live credit execution",
    tags: ["Live E2E", "Real Media"],
    nodes,
    edges
  } } }));
})();
