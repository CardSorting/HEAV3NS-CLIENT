/**
 * Authentic World Animation & Ambient FX Specs (`worldAnimationsData.ts`).
 *
 * Extracted deterministically from each world's original Lua script:
 *   - `uvScrolls`: Exact `SetTex0UVSpeed(u, v)` speeds for waterfalls, fountains, rivers,
 *     waves, energy conduits, red lights, and flags (126 animated surfaces across 17 realms).
 *   - `skyRotations`: Exact `SetRotationSpeed(deg/s)` spins for drifting cloud domes.
 *   - `fxAnchors`: Exact 3D fountain, waterfall, stream, ember, and alchemy bubble anchors
 *     derived from `Add3DEffectBGM_LUA` spatial coordinates (DirectX LH cm).
 */

export interface WorldUvScrollSpec {
  readonly node: string;
  readonly u: number;
  readonly v: number;
}

export interface WorldSkyRotationSpec {
  readonly node: string;
  readonly degPerSec: number;
}

export type WorldFxAnchorKind = "fountain" | "waterfall" | "mist" | "embers" | "bubbles";

export interface WorldFxAnchorSpec {
  readonly kind: WorldFxAnchorKind;
  /** DirectX LH coordinates in centimeters (converted to glTF RH meters via `* 0.01`, `-z`). */
  readonly pos: readonly [number, number, number];
  readonly source: string;
}

export interface WorldAnimationSpec {
  readonly uvScrolls: readonly WorldUvScrollSpec[];
  readonly skyRotations: readonly WorldSkyRotationSpec[];
  readonly fxAnchors: readonly WorldFxAnchorSpec[];
}

export const WORLD_ANIMATIONS_BY_SLUG: Readonly<Record<string, WorldAnimationSpec>> = {
  "ruben_village": {
    "uvScrolls": [
      {
        "node": "Obj_14_Ruben_Villeage_Alpa4pokpo.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_15_Ruben_Villeage_Alpa5pokpo.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_16_Ruben_Villeage_Alpa6pokpo.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_17_Ruben_Villeage_Alpa6water.Y",
        "u": 0.0,
        "v": -0.8
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "mist",
        "pos": [
          3117.0,
          68.0,
          0.0
        ],
        "source": "Amb_Ruben_Village_Stream.ogg"
      },
      {
        "kind": "waterfall",
        "pos": [
          3117.0,
          68.0,
          4000.0
        ],
        "source": "Amb_Ruben_Tree_Waterfall.ogg"
      }
    ]
  },
  "elder_village": {
    "uvScrolls": [
      {
        "node": "Obj_25_Elder_Village_center_bunsu_UV.Y",
        "u": 0.0,
        "v": -0.7
      },
      {
        "node": "Obj_166_Elder_Village_tech_build_uv.Y",
        "u": -0.5,
        "v": 0.0
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "bubbles",
        "pos": [
          4190.0,
          1662.0,
          167.0
        ],
        "source": "Village_Alchemy_Bubble.ogg"
      },
      {
        "kind": "fountain",
        "pos": [
          -1116.0,
          372.0,
          -376.0
        ],
        "source": "Amb_Elder_Village_WaterFountain1.ogg"
      },
      {
        "kind": "fountain",
        "pos": [
          1066.0,
          372.0,
          -390.0
        ],
        "source": "Amb_Elder_Village_WaterFountain2.ogg"
      }
    ]
  },
  "besma_village": {
    "uvScrolls": [],
    "skyRotations": [
      {
        "node": "SkyDome_0_BESMA_VILLAGE_CLOUD02.Y",
        "degPerSec": -1.0
      },
      {
        "node": "SkyDome_2_BESMA_VILLAGE_CLOUD01.Y",
        "degPerSec": 1.0
      }
    ],
    "fxAnchors": [
      {
        "kind": "bubbles",
        "pos": [
          -2404.0,
          5021.0,
          -3106.0
        ],
        "source": "Village_Alchemy_Bubble.ogg"
      }
    ]
  },
  "altera_village": {
    "uvScrolls": [
      {
        "node": "Obj_40_Altera_village_bigsang_ganpan2.Y",
        "u": 0.0,
        "v": -1.5
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "bubbles",
        "pos": [
          3373.0,
          2360.0,
          628.0
        ],
        "source": "Village_Alchemy_Bubble.ogg"
      }
    ]
  },
  "feita_village": {
    "uvScrolls": [
      {
        "node": "Obj_21_Field_Peita_Villeage_water_001.Y",
        "u": 0.3,
        "v": 0.0
      },
      {
        "node": "Obj_22_Field_Peita_Villeage_water_002.Y",
        "u": 0.2,
        "v": 0.0
      },
      {
        "node": "Obj_23_Field_Peita_Villeage_water_003.Y",
        "u": 0.0,
        "v": 0.3
      },
      {
        "node": "Obj_24_Field_Peita_Villeage_water_004.Y",
        "u": 0.0,
        "v": 0.4
      },
      {
        "node": "Obj_25_Field_Peita_Villeage_water_005.Y",
        "u": 0.0,
        "v": 0.6
      },
      {
        "node": "Obj_26_Field_Peita_Villeage_water_006.Y",
        "u": 0.0,
        "v": 0.4
      },
      {
        "node": "Obj_27_Field_Peita_Villeage_water_007.Y",
        "u": 0.0,
        "v": 0.4
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "mist",
        "pos": [
          -7414.0,
          337.0,
          -4000.0
        ],
        "source": "Amb_Peita_Field_Rest_Water01.ogg"
      },
      {
        "kind": "mist",
        "pos": [
          -10150.0,
          377.0,
          -4000.0
        ],
        "source": "Amb_Peita_Field_Rest_Water02.ogg"
      },
      {
        "kind": "mist",
        "pos": [
          -11795.0,
          1200.0,
          -5500.0
        ],
        "source": "Amb_Peita_Field_Rest_Water03.ogg"
      },
      {
        "kind": "embers",
        "pos": [
          -8252.0,
          437.0,
          -6600.0
        ],
        "source": "Amb_Peita_Field_Rest_Fire01.ogg"
      },
      {
        "kind": "embers",
        "pos": [
          -6725.0,
          1777.0,
          -874.0
        ],
        "source": "Amb_Peita_Field_Rest_Fire02.ogg"
      }
    ]
  },
  "velder_village": {
    "uvScrolls": [
      {
        "node": "Obj_27_Velder_village_alpa_redlight1.Y",
        "u": 0.0,
        "v": 0.15
      },
      {
        "node": "Obj_28_Velder_village_alpa_redlight2.Y",
        "u": 0.0,
        "v": 0.12
      },
      {
        "node": "Obj_29_Velder_village_alpa_redlight3.Y",
        "u": 0.0,
        "v": 0.15
      },
      {
        "node": "Obj_30_Velder_village_alpa_redlight4.Y",
        "u": 0.0,
        "v": 0.1
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "bubbles",
        "pos": [
          1775.0,
          467.0,
          -198.0
        ],
        "source": "Village_Alchemy_Bubble.ogg"
      }
    ]
  },
  "hamel_village": {
    "uvScrolls": [
      {
        "node": "Obj_18_Village_Hamel_Bank_Water.Y",
        "u": 0.0,
        "v": -1.2
      },
      {
        "node": "Obj_19_Village_Hamel_Bank_Water_Back.Y",
        "u": 0.0,
        "v": -1.2
      },
      {
        "node": "Obj_51_Village_Hamel_Fountain_Water_Left01.Y",
        "u": 0.0,
        "v": -1.5
      },
      {
        "node": "Obj_52_Village_Hamel_Fountain_Water_Left02.Y",
        "u": 0.0,
        "v": -1.2
      },
      {
        "node": "Obj_53_Village_Hamel_Fountain_Water_Left03.Y",
        "u": 0.0,
        "v": -1.2
      },
      {
        "node": "Obj_54_Village_Hamel_Fountain_Water_Right01.Y",
        "u": 0.0,
        "v": -1.5
      },
      {
        "node": "Obj_55_Village_Hamel_Fountain_Water_Right02.Y",
        "u": 0.0,
        "v": -1.2
      },
      {
        "node": "Obj_56_Village_Hamel_Fountain_Water_Right03.Y",
        "u": 0.0,
        "v": -1.2
      },
      {
        "node": "Obj_123_Village_Hamel_Waterfall01_1.Y",
        "u": 0.0,
        "v": -0.9
      },
      {
        "node": "Obj_124_Village_Hamel_Waterfall01_2.Y",
        "u": 0.0,
        "v": -0.9
      },
      {
        "node": "Obj_125_Village_Hamel_Waterfall02_1.Y",
        "u": 0.0,
        "v": -0.7
      },
      {
        "node": "Obj_126_Village_Hamel_Waterfall02_2.Y",
        "u": 0.0,
        "v": -0.7
      },
      {
        "node": "Obj_128_Village_Hamel_Waterfall_Far01.Y",
        "u": 0.0,
        "v": -1.0
      },
      {
        "node": "Obj_129_Village_Hamel_Waterfall_Far02.Y",
        "u": 0.0,
        "v": -1.0
      },
      {
        "node": "Obj_130_Village_Hamel_Waterfall_Far03.Y",
        "u": 0.0,
        "v": -1.0
      },
      {
        "node": "Obj_131_Village_Hamel_Waterfall_Far04.Y",
        "u": 0.0,
        "v": -1.0
      },
      {
        "node": "Obj_133_Village_Hamel_Waterfall_Wave01.Y",
        "u": 0.8,
        "v": 0.0
      },
      {
        "node": "Obj_134_Village_Hamel_Waterfall_Wave02.Y",
        "u": -0.8,
        "v": 0.0
      },
      {
        "node": "Obj_140_Village_Hamel_WeaponShop_Water.Y",
        "u": 0.0,
        "v": -1.2
      }
    ],
    "skyRotations": [
      {
        "node": "SkyDome_1_VILLAGE_HAMEL_CLOUD01.Y",
        "degPerSec": 0.5
      },
      {
        "node": "SkyDome_2_VILLAGE_HAMEL_CLOUD02.Y",
        "degPerSec": 0.75
      },
      {
        "node": "SkyDome_3_VILLAGE_HAMEL_CLOUD03.Y",
        "degPerSec": 0.9
      }
    ],
    "fxAnchors": [
      {
        "kind": "bubbles",
        "pos": [
          1402.0,
          585.0,
          4053.0
        ],
        "source": "Village_Alchemy_Bubble.ogg"
      },
      {
        "kind": "fountain",
        "pos": [
          -6981.0,
          585.0,
          1461.0
        ],
        "source": "Amb_Hamel_Village_BronzeFountain1.ogg"
      },
      {
        "kind": "fountain",
        "pos": [
          7342.0,
          585.0,
          1291.0
        ],
        "source": "Amb_Hamel_Village_BronzeFountain2.ogg"
      },
      {
        "kind": "waterfall",
        "pos": [
          0.0,
          465.0,
          1854.0
        ],
        "source": "Amb_Hamel_Village_BigWaterFall.ogg"
      }
    ]
  },
  "sander_village": {
    "uvScrolls": [
      {
        "node": "Obj_28_sand_villeage_arche_water_uv.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_54_sand_villeage_bunsu_water_uv1.Y",
        "u": 0.0,
        "v": -1.0
      },
      {
        "node": "Obj_55_sand_villeage_bunsu_water_uv2.Y",
        "u": 0.0,
        "v": -1.0
      },
      {
        "node": "Obj_56_sand_villeage_bunsu_water_uv2dark.Y",
        "u": 0.0,
        "v": -1.0
      },
      {
        "node": "Obj_79_sand_villeage_gro3_water.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_112_sand_villeage_mid_water_shake.Y",
        "u": 0.0,
        "v": -0.7
      },
      {
        "node": "Obj_113_sand_villeage_mid_water_uv.Y",
        "u": 0.0,
        "v": 0.5
      },
      {
        "node": "Obj_141_sand_villeage_water_sub.Y",
        "u": 0.0,
        "v": 0.09
      },
      {
        "node": "Obj_148_sand_villeage_windmaker2_stand.Y",
        "u": 1.4,
        "v": 1.4
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "mist",
        "pos": [
          -9582.0,
          583.0,
          -5981.0
        ],
        "source": "Amb_Sander_Village_Water1.ogg"
      },
      {
        "kind": "mist",
        "pos": [
          -8125.0,
          569.0,
          -2860.0
        ],
        "source": "Amb_Sander_Village_Water2.ogg"
      },
      {
        "kind": "mist",
        "pos": [
          684.0,
          1145.0,
          -449.0
        ],
        "source": "Amb_Sander_Village_Water3.ogg"
      },
      {
        "kind": "mist",
        "pos": [
          438.0,
          1229.0,
          -8953.0
        ],
        "source": "Amb_Sander_Village_Water4.ogg"
      },
      {
        "kind": "fountain",
        "pos": [
          2630.0,
          1421.0,
          -5812.0
        ],
        "source": "Amb_Sander_Village_WaterFountain.ogg"
      }
    ]
  },
  "elder_rest": {
    "uvScrolls": [
      {
        "node": "Obj_25_Field_Elder_Stage0_pokpo1.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_26_Field_Elder_Stage0_pokpo1_sub.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_27_Field_Elder_Stage0_pokpo2.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_28_Field_Elder_Stage0_pokpo2_sub.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_29_Field_Elder_Stage0_pokpo3.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_30_Field_Elder_Stage0_pokpo4.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_32_Field_Elder_Stage0_water1.Y",
        "u": 0.0,
        "v": 0.26
      },
      {
        "node": "Obj_33_Field_Elder_Stage0_water1_pong.Y",
        "u": 0.3,
        "v": 0.1
      },
      {
        "node": "Obj_34_Field_Elder_Stage0_water1_sub.Y",
        "u": 0.2,
        "v": 0.0
      },
      {
        "node": "Obj_39_Field_Elder_Stage1_bunsu2in.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_40_Field_Elder_Stage1_bunsu2out.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_75_Field_Elder_StageRest_bunsu1in.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_76_Field_Elder_StageRest_bunsu1out.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_91_Field_Elder_StageRest_water1.Y",
        "u": 0.07,
        "v": 0.0
      },
      {
        "node": "Obj_92_Field_Elder_StageRest_water1sub.Y",
        "u": 0.2,
        "v": 0.0
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "fountain",
        "pos": [
          16108.0,
          2819.0,
          -1846.0
        ],
        "source": "Amb_Elder_FieldRest_Fountain1.ogg"
      },
      {
        "kind": "fountain",
        "pos": [
          20878.0,
          3010.0,
          -1829.0
        ],
        "source": "Amb_Elder_FieldRest_Fountain2.ogg"
      }
    ]
  },
  "besma_rest": {
    "uvScrolls": [
      {
        "node": "Obj_11_Field_Besma_Stage0_G01_Hosu_Pokpo0.Y",
        "u": 0.0,
        "v": -0.2
      },
      {
        "node": "Obj_12_Field_Besma_Stage0_G01_Hosu_Pokpo1.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_13_Field_Besma_Stage0_G01_Hosu_Pokpo2.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_16_Field_Besma_Stage0_G01_Under_Pokpo01.Y",
        "u": 0.0,
        "v": 0.2
      },
      {
        "node": "Obj_17_Field_Besma_Stage0_G01_Under_Pokpo02.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_18_Field_Besma_Stage0_G01_Under_Pokpo03.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_21_Field_Besma_Stage0_G01_Won_Hosu1.Y",
        "u": 0.0,
        "v": 0.1
      },
      {
        "node": "Obj_22_Field_Besma_Stage0_G01_Won_Hosu2.Y",
        "u": -0.1,
        "v": 0.0
      },
      {
        "node": "Obj_23_Field_Besma_Stage0_G01_Won_Hosu3.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_31_Field_Besma_Stage0_G03_Hosu_Pokpo0.Y",
        "u": 0.0,
        "v": -0.2
      },
      {
        "node": "Obj_32_Field_Besma_Stage0_G03_Hosu_Pokpo1.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_33_Field_Besma_Stage0_G03_Hosu_Pokpo2.Y",
        "u": 0.0,
        "v": 0.2
      },
      {
        "node": "Obj_34_Field_Besma_Stage0_G03_Hosu_Pokpo3.Y",
        "u": 0.2,
        "v": 0.0
      },
      {
        "node": "Obj_37_Field_Besma_Stage0_G03_Pado.Y",
        "u": 0.0,
        "v": 0.3
      },
      {
        "node": "Obj_41_Field_Besma_Stage0_G04_Hosu_Pokpo0.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_42_Field_Besma_Stage0_G04_Hosu_Pokpo1.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_43_Field_Besma_Stage0_G04_Hosu_Pokpo2.Y",
        "u": 0.0,
        "v": -0.2
      },
      {
        "node": "Obj_48_Field_Besma_Stage0_Sea_Pado.Y",
        "u": 0.0,
        "v": 0.1
      }
    ],
    "skyRotations": [],
    "fxAnchors": []
  },
  "altera_rest": {
    "uvScrolls": [
      {
        "node": "Obj_1_Field_Altera_Rest_Stage_Power_Source_Electricity.Y",
        "u": 0.3,
        "v": 0.0
      },
      {
        "node": "Obj_2_Field_Altera_Rest_Stage_Power_Source_Energy.Y",
        "u": 0.0,
        "v": -1.5
      },
      {
        "node": "Obj_4_Field_Altera_Rest_Stage_Power_Source_Gem_B.Y",
        "u": 0.0,
        "v": 0.05
      },
      {
        "node": "Obj_5_Field_Altera_Rest_Stage_Power_Source_Gem_B.Y",
        "u": 0.0,
        "v": 0.05
      },
      {
        "node": "Obj_30_Field_Altera_Rest_Stage_Water_A.Y",
        "u": 0.0,
        "v": -0.7
      },
      {
        "node": "Obj_31_Field_Altera_Rest_Stage_Water_AA.Y",
        "u": 0.0,
        "v": -0.7
      },
      {
        "node": "Obj_32_Field_Altera_Rest_Stage_Water_B.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_33_Field_Altera_Rest_Stage_Water_BB.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_34_Field_Altera_Rest_Stage_Water_C.Y",
        "u": 0.0,
        "v": -0.45
      },
      {
        "node": "Obj_35_Field_Altera_Rest_Stage_Water_CC.Y",
        "u": 0.0,
        "v": -0.45
      },
      {
        "node": "Obj_36_Field_Altera_Rest_Stage_Water_D.Y",
        "u": 0.0,
        "v": -0.1
      },
      {
        "node": "Obj_37_Field_Altera_Rest_Stage_Water_DD.Y",
        "u": 0.0,
        "v": -0.1
      },
      {
        "node": "Obj_38_Field_Altera_Rest_Stage_Water_Fall_A.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_39_Field_Altera_Rest_Stage_Water_Fall_B.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_40_Field_Altera_Rest_Stage_Water_Fall_C.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_41_Field_Altera_Rest_Stage_Water_Fall_D.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_42_Field_Altera_Rest_Stage_Water_Fall_E.Y",
        "u": 0.0,
        "v": -0.3
      }
    ],
    "skyRotations": [
      {
        "node": "SkyDome_0_FIELD_ALTERA_STAGE0_SKY.Y",
        "degPerSec": 0.5
      }
    ],
    "fxAnchors": [
      {
        "kind": "waterfall",
        "pos": [
          -350.0,
          5753.0,
          -19134.0
        ],
        "source": "Amb_Altera_FieldRest_WaterFall1.ogg"
      },
      {
        "kind": "waterfall",
        "pos": [
          -4170.0,
          5489.0,
          -17554.0
        ],
        "source": "Amb_Altera_FieldRest_WaterFall2.ogg"
      }
    ]
  },
  "feita_rest": {
    "uvScrolls": [
      {
        "node": "Obj_21_Field_Peita_Villeage_water_001.Y",
        "u": 0.3,
        "v": 0.0
      },
      {
        "node": "Obj_22_Field_Peita_Villeage_water_002.Y",
        "u": 0.2,
        "v": 0.0
      },
      {
        "node": "Obj_23_Field_Peita_Villeage_water_003.Y",
        "u": 0.0,
        "v": 0.3
      },
      {
        "node": "Obj_24_Field_Peita_Villeage_water_004.Y",
        "u": 0.0,
        "v": 0.4
      },
      {
        "node": "Obj_25_Field_Peita_Villeage_water_005.Y",
        "u": 0.0,
        "v": 0.6
      },
      {
        "node": "Obj_26_Field_Peita_Villeage_water_006.Y",
        "u": 0.0,
        "v": 0.4
      },
      {
        "node": "Obj_27_Field_Peita_Villeage_water_007.Y",
        "u": 0.0,
        "v": 0.4
      }
    ],
    "skyRotations": [],
    "fxAnchors": []
  },
  "velder_rest": {
    "uvScrolls": [
      {
        "node": "Obj_3_Field_Velder_Rest_Sea01.Y",
        "u": 0.0,
        "v": 0.08
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "mist",
        "pos": [
          -2934.0,
          800.0,
          100.0
        ],
        "source": "Amb_Velder_Field_Water02.ogg"
      }
    ]
  },
  "hamel_rest": {
    "uvScrolls": [
      {
        "node": "Obj_0_Field_Hamel_Lord_Water_A_wave_A.Y",
        "u": 0.0,
        "v": 0.1
      },
      {
        "node": "Obj_1_Field_Hamel_Lord_Water_A_wave_B.Y",
        "u": 0.0,
        "v": 0.1
      },
      {
        "node": "Obj_2_Field_Hamel_Lord_Water_A_wave_C.Y",
        "u": 0.0,
        "v": 0.1
      },
      {
        "node": "Obj_9_Field_Hamel_Rest_Stage_Canter_Waterfall_Wave_B.Y",
        "u": -0.1,
        "v": 0.0
      },
      {
        "node": "Obj_11_Field_Hamel_Rest_Stage_Canter_Waterfall_Wave_D.Y",
        "u": 0.05,
        "v": 0.0
      },
      {
        "node": "Obj_20_Field_Hamel_Rest_Stage_Start_B_WaterFall_AA.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_21_Field_Hamel_Rest_Stage_Start_B_WaterFall_BB.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_23_Field_Hamel_Rest_Stage_Start_B_WaterFall_DD.Y",
        "u": 0.0,
        "v": 0.01
      },
      {
        "node": "Obj_34_Field_Hamel_Stage0_Canter_Distant_view_Waterfall_Far_A.Y",
        "u": 0.3,
        "v": 0.0
      },
      {
        "node": "Obj_35_Field_Hamel_Stage0_Canter_Distant_view_Waterfall_Far_B.Y",
        "u": 0.0,
        "v": -0.2
      },
      {
        "node": "Obj_49_Field_Hamel_Stage1_F_Water_A.Y",
        "u": 0.1,
        "v": 0.1
      },
      {
        "node": "Obj_50_Field_Hamel_Stage1_F_Water_A.Y",
        "u": -0.1,
        "v": 0.1
      },
      {
        "node": "Obj_55_Field_Hamel_Stage1_Lord_A_WaterFall_A.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_56_Field_Hamel_Stage1_Lord_A_WaterFall_B.Y",
        "u": 0.0,
        "v": -0.2
      },
      {
        "node": "Obj_60_Field_Hamel_Stage1_Lord_End_WaterFall_A.Y",
        "u": 0.0,
        "v": -0.5
      },
      {
        "node": "Obj_61_Field_Hamel_Stage1_Lord_End_WaterFall_B.Y",
        "u": 0.0,
        "v": -0.4
      },
      {
        "node": "Obj_78_Field_Hamel_Stage1_UpLord_C_WaterFall_A.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_79_Field_Hamel_Stage1_UpLord_C_WaterFall_B.Y",
        "u": 0.0,
        "v": -0.3
      },
      {
        "node": "Obj_80_Field_Hamel_Stage1_UpLord_C_WaterFall_C.Y",
        "u": 0.0,
        "v": 0.1
      },
      {
        "node": "Obj_84_Field_Hamel_Stage1_Water_B_Ground_A.Y",
        "u": -0.02,
        "v": 0.02
      },
      {
        "node": "Obj_85_Field_Hamel_Stage1_Water_B_Ground_A.Y",
        "u": 0.02,
        "v": 0.02
      }
    ],
    "skyRotations": [],
    "fxAnchors": [
      {
        "kind": "waterfall",
        "pos": [
          51870.0,
          4350.0,
          -2500.0
        ],
        "source": "Amb_Hamel_Field_WaterFall02.ogg"
      }
    ]
  },
  "velder_ship_to_hamel": {
    "uvScrolls": [
      {
        "node": "Obj_10_Ship_Part04_flag.Y",
        "u": 0.1,
        "v": 0.2
      }
    ],
    "skyRotations": [
      {
        "node": "SkyDome_0_BATTLE_SHIP_STAGE_CLOUD_BACK.Y",
        "degPerSec": -3.5
      },
      {
        "node": "SkyDome_1_BATTLE_SHIP_STAGE_CLOUD_FRONT.Y",
        "degPerSec": -5.0
      }
    ],
    "fxAnchors": []
  }
} as const;
