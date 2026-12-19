// ─────────────────────────────────────────────────────────────────────────────
// Idle routine art: six drawn poses per companion and stage, on the same grid,
// palette keys and ground row as `petMaps.ts`. Each sheet lays the poses side
// by side in `PET_IDLE_POSES` order:
//
//   stretch  yawn  crouch  pounce  sleep  breathe
//
// A stretch and a yawn close the eyes; a crouch and a pounce keep them open;
// sleep and breathe are one sleeping pose whose back (or wings) rises a whole
// pixel. Poses move by redrawing cells, never by scaling or rotating.
// ─────────────────────────────────────────────────────────────────────────────

import type { PixelMap } from "@/components/PixelSprite";
import type { PetStage } from "./petLevel";
import type { PetType } from "./types";

export const PET_IDLE_POSES = ["stretch", "yawn", "crouch", "pounce", "sleep", "breathe"] as const;
export type PetIdlePose = (typeof PET_IDLE_POSES)[number];

function sheet(frames: string): Record<PetIdlePose, PixelMap> {
  const rows = frames.trim().split("\n").map((line) => line.trim().split(/\s+/));
  const column = (pose: PetIdlePose) => rows.map((row) => row[PET_IDLE_POSES.indexOf(pose)]);
  return {
    stretch: column("stretch"),
    yawn: column("yawn"),
    crouch: column("crouch"),
    pounce: column("pounce"),
    sleep: column("sleep"),
    breathe: column("breathe"),
  };
}

export const PET_IDLE_ART: Record<PetType, Record<PetStage, Record<PetIdlePose, PixelMap>>> = {
  cat: {
    young: sheet(`
      .....c.  .C...C.  .......  .C...C.  .......  .......
      .C...Cc  .CCCCC.  .C...C.  cCCCCC.  .......  ...c...
      .CCCCCc  .CcNcC.  .CCCCC.  cCENCE.  .C.c.C.  .CcccC.
      .CcNcC.  .CCNCCc  .CENCEc  .CCCCCc  .CCCCC.  .CCCCC.
      cCCCCCc  .cc.cc.  cCCCCCc  ....cc.  cCcNcCc  cCcNcCc
    `),
    grown: sheet(`
      .........c.  .C.......C.  ...........  .C.......C.  ...........  ...........
      ........c..  .CCCCCCCCC.  ...........  .CCCCCCCCC.  ...........  ...........
      ....CCC.c..  .CCcCCCcCC.  .C.......C.  cCCECCCECC.  ...........  ....CCC....
      .C.ccccc.C.  .CCCCNCCCC.  .CCCCCCCCC.  cCCCCNCCCC.  .C..ccc..C.  .C.ccccc.C.
      .CCCCCCCCC.  ...CCNCCcc.  .CCECCCECC.  .ccCCCCCcc.  .CCCCCCCCC.  .CCCCCCCCC.
      .CCcCCCcCC.  ...CCCCC.c.  .CCCCNCCCC.  ...CCCCC.c.  .CCcCCCcCC.  .CCcCCCcCC.
      .CCCCNCCCC.  ...CCCCC.c.  ...CCCCCccc  ...CCCCC.c.  .CCCCNCCCC.  .CCCCNCCCC.
      cccc...cccc  ...cc.cc...  ..ccCCCcc..  ......cc...  ccCCCCCCCcc  ccCCCCCCCcc
    `),
    full: sheet(`
      ............c..  .C...........C.  ...............  .C...........C.  ...............  ...............
      ...........c...  .CCCCCCCCCCCCC.  ...............  .CCCCCCCCCCCCC.  ...............  ...............
      ...........c...  .CCCcCCCCCcCCC.  ...............  cCCCECCCCCECCC.  ...............  ...............
      .....CCCCC.c...  .CCCCCCCCCCCCC.  .C...........C.  cCCCCCCCCCCCCC.  ...............  ...............
      ....CCCCCCC....  .CCCCCCNCCCCCC.  .CCCCCCCCCCCCC.  cCCCCCCNCCCCCC.  ...............  ...............
      ....CCCCCCC....  ....CCNNNCCcc..  .CCCECCCCCECCC.  .cccCCCCCCCcc..  ...............  .....CCCCC.....
      .C..ccccccc..C.  ....CCNNNCCc.c.  .CCCCCCCCCCCCC.  ....CCCCCCCc.c.  .C...ccccc...C.  .C..ccccccc..C.
      .CCCCCCCCCCCCC.  ....CCCCCCC..c.  .CCCCCCNCCCCCC.  ....CCCCCCC..c.  .CCCCCCCCCCCCC.  .CCCCCCCCCCCCC.
      .CCCcCCCCCcCCC.  ....CCCCCCC..c.  ....CCCCCCCcccc  ....CCCCCCC..c.  .CCCcCCCCCcCCC.  .CCCcCCCCCcCCC.
      .CCCCCCCCCCCCC.  ....CCCCCCC....  ....CCCCCCC....  ....CCCCCCC....  .CCCCCCCCCCCCC.  .CCCCCCCCCCCCC.
      .CCCCCCNCCCCCC.  ....CCCCCCC....  ....CCCCCCC....  ....CCCCCCC....  .CCCCCCNCCCCCC.  .CCCCCCNCCCCCC.
      ccccc.....ccccc  ....ccc.ccc....  ...cccc.cccc...  ........ccc....  cccCCCCCCCCCccc  cccCCCCCCCCCccc
    `),
  },
  dog: {
    young: sheet(`
      ..ccc.c  CC...CC  .......  CC...CC  .......  .......
      CC...CC  cCcCcCc  CC...CC  cCECECc  .......  ...c...
      cCcCcCc  .CMNMC.  cCECECc  .CCMMC.  CC.c.CC  CCcccCC
      .CCMMC.  .CCNCC.  .CCMMCc  cCCCCCc  cCcCcCc  cCcCcCc
      ccc.ccc  .cc.cc.  cCCCCCc  ..c.c..  cCCMMCc  cCCMMCc
    `),
    grown: sheet(`
      .........c.  .CC.....CC.  ...........  .CC.....CC.  ...........  ...........
      ........c..  .cCCCCCCCc.  ...........  .cCCCCCCCc.  ...........  ...........
      ....CCCCc..  .cCcCCCcCc.  .CC.....CC.  .cCECCCECc.  ...........  ....CCC....
      .CCcccccCC.  ..CCMNMCC..  .cCCCCCCCc.  ..CCMMMCC..  .CC.ccc.CC.  .CCcccccCC.
      .cCCCCCCCc.  ...CCNCCc..  .cCECCCECc.  ..cCCCCCcc.  .cCCCCCCCc.  .cCCCCCCCc.
      .cCcCCCcCc.  ...CCCCC...  ..CCMMMCCc.  ..c.CCC.c..  .cCcCCCcCc.  .cCcCCCcCc.
      ..CCMMMCC..  ...CCCCC...  ...CCCCCc..  ....CCC....  ..CCMMMCC..  ..CCMMMCC..
      cccc...cccc  ...cc.cc...  ..ccCCCcc..  ...cc.cc...  ccCCCCCCCcc  ccCCCCCCCcc
    `),
    full: sheet(`
      ...........c...  .CC.........CC.  ...............  .CC.........CC.  ...............  ...............
      ...........c...  .cCCCCCCCCCCCc.  ...............  .cCCCCCCCCCCCc.  ...............  ...............
      ..........c....  .cCCcCCCCCcCCc.  ...............  .cCCECCCCCECCc.  ...............  ...............
      .....CCCCCc....  ..CCCMMNMMCCC..  .CC.........CC.  ..CCCMMMMMCCC..  ...............  ...............
      ....CCCCCCC....  ..CCCCCNCCCCC..  .cCCCCCCCCCCCc.  ..CCCCCCCCCCC..  ...............  ...............
      ....CCCCCCC....  ...CCCCCCCcc...  .cCCECCCCCECCc.  ..cCCCCCCCCcc..  ...............  .....CCCCC.....
      .CC.ccccccc.CC.  ...CCCCCCC.c...  ..CCCMMMMMCCC..  ..c.CCCCCC.c...  .CC..ccccc..CC.  .CC.ccccccc.CC.
      .cCCCCCCCCCCCc.  ...CCCCCCC.....  ..CCCCCCCCCCCc.  ....CCCCCC.....  .cCCCCCCCCCCCc.  .cCCCCCCCCCCCc.
      .cCCcCCCCCcCCc.  ....CCCCC......  ...CCCCCCCcc.c.  ....CCCCC......  .cCCcCCCCCcCCc.  .cCCcCCCCCcCCc.
      ..CCCMMMMMCCC..  ....CCCCC......  ...CCCCCCC..c..  ....CCCCC......  ..CCCMMMMMCCC..  ..CCCMMMMMCCC..
      ..CCCCCCCCCCC..  ....CCCCC......  ..cCCCCCCCc....  ....CCCCC......  ..CCCCCCCCCCC..  ..CCCCCCCCCCC..
      ccccc.....ccccc  ....ccc.ccc....  ..cccc..cccc...  ....ccc.ccc....  cccCCCCCCCCCccc  cccCCCCCCCCCccc
    `),
  },
  dragon: {
    young: sheet(`
      cc...cc  .c...c.  .......  cc...cc  .......  .......
      cCCCCCc  .CCCCC.  .c...c.  c.CCC.c  .......  .......
      cCcNcCc  .CcNcC.  .CCCCC.  .CENCE.  .c...c.  .c...c.
      cCCCCCc  cCCNCCc  .CENCE.  .CCCCC.  .CCCCC.  cCCCCCc
      .cc.cc.  .cc.cc.  cCCCCCc  ..c.c..  cCcNcCc  cCcNcCc
    `),
    grown: sheet(`
      ...c...c...  ...c...c...  ...........  c..c...c..c  ...........  ...........
      ...c...c...  ...c...c...  ...........  cc.c...c.cc  ...........  ...........
      ..CCCCCCC..  ..CCCCCCC..  ...c...c...  .cCCCCCCCc.  ...c...c...  ...c...c...
      ..CcCCCcC..  ..CcCCCcC..  ...c...c...  ..CECCCEC..  ...c...c...  ...c...c...
      ccCCCNCCCcc  ..CCCNCCC..  ..CCCCCCC..  ..CCCNCCC..  ..CCCCCCC..  ..CCCCCCC..
      cccCCCCCccc  .cCCCNCCCc.  ..CECCCEC..  ..CCCCCCC..  ..CcCCCcC..  c.CcCCCcC.c
      c..CCCCC.cc  ...CCCCC.c.  .cCCCNCCCc.  ...CCCCC.c.  .cCCCNCCCc.  ccCCCNCCCcc
      ...cc.cc...  ...cc.cc...  ..cCCCCCcc.  ......cc...  ccCCCCCCCcc  ccCCCCCCCcc
    `),
    full: sheet(`
      ...cc.....cc...  ...cc.....cc...  ...............  c..cc.....cc..c  ...............  ...............
      ...cc.....cc...  ...cc.....cc...  ...............  cc.cc.....cc.cc  ...............  ...............
      .CCCCCCCCCCCCC.  .CCCCCCCCCCCCC.  ...............  cCCCCCCCCCCCCCc  ...............  ...............
      .CCCcCCCCCcCCC.  .CCCcCCCCCcCCC.  ...cc.....cc...  cCCCECCCCCECCCc  ...............  ...............
      cCCCCCCNCCCCCCc  .CCCCCCNCCCCCC.  ...cc.....cc...  .CCCCCCNCCCCCC.  ...............  ...............
      ccCCCCCCCCCCCcc  .cCCCCCNCCCCCc.  .CCCCCCCCCCCCC.  ..CCCCCCCCCCC..  ...cc.....cc...  ...cc.....cc...
      cccCCCCCCCCCccc  .ccCCCCNCCCCcc.  .CCCECCCCCECCC.  ...CCCCCCCCC...  ...cc.....cc...  ...cc.....cc...
      c.ccCCCCCCCcc.c  .cccCCCCCCCccc.  .CCCCCCNCCCCCC.  ...CCCCCCCCC...  .CCCCCCCCCCCCC.  .CCCCCCCCCCCCC.
      c..CCCCCCCc...c  ...CCCCCCCc....  .cccCCCCCCCccc.  ...CCCCCCCCcc..  .CCCcCCCCCcCCC.  .CCCcCCCCCcCCC.
      ....CCCCCCC..c.  ....CCCCCCC..c.  ...CCCCCCCc..c.  ....CCCCCCC..c.  .CCCCCCNCCCCCC.  cCCCCCCNCCCCCCc
      ....CCCCCCC..c.  ....CCCCCCC..c.  ..cCCCCCCCCc.c.  ....CCCCCCC..c.  .ccCCCCCCCCCcc.  cccCCCCCCCCCccc
      ....ccc.ccc....  ....ccc.ccc....  ..cccc..cccc...  ....ccc.ccc....  cccCCCCCCCCCccc  cccCCCCCCCCCccc
    `),
  },
  rabbit: {
    young: sheet(`
      .......  ..C.C..  .......  .C...C.  .......  .......
      ..C.C..  ..C.C..  .......  ..C.C..  .......  ..ccc..
      .CcNcC.  .CcNcC.  .CC.CC.  .CENCE.  .CCCCC.  .CCCCC.
      .CCCWW.  .CCNWW.  .CENCE.  .CCCWWc  .CcNcC.  .CcNcC.
      ccc.ccc  .cc.cc.  cCCCWWc  .cc....  cCCCWWc  cCCCWWc
    `),
    grown: sheet(`
      ...........  ....C.C....  ...........  ..C.....C..  ...........  ...........
      ...........  ....C.C....  ...........  ...C...C...  ...........  ...........
      ....cccWW..  ....C.C....  ...........  ....C.C....  ...........  .....C.....
      .....C.C...  ..CCCCCCC..  ...CC.CC...  ..CCCCCCC..  ....ccc....  ...ccccc...
      ..CCCCCCC..  ..CcCCCcC..  ..CCCCCCC..  ..CECCCEC..  ..CCCCCCC..  ..CCCCCCC..
      ..CcCCCcC..  ..CCCNCCC..  ..CECCCEC..  ..CCCNCCC..  ..CcCCCcC..  ..CcCCCcC..
      ..CCCNCCC..  ...CCNCCWW.  ..CCCNCCCWW  ...CCCCCWWc  ..CCCNCCC..  ..CCCNCCC..
      cccc...cccc  ...cc.cc...  ..cCCCCCcW.  ...cc......  ..cCCCCCWW.  ..cCCCCCWW.
    `),
    full: sheet(`
      ...............  ....CC...CC....  ...............  ..CC.......CC..  ...............  ...............
      ...............  ....CC...CC....  ...............  ...CC.....CC...  ...............  ...............
      ...............  ....CC...CC....  ...............  ....CC...CC....  ...............  ...............
      .....CCCCCWW...  ....CC...CC....  ....CC...CC....  ....CC...CC....  ...............  ...............
      ....cccccccWW..  ..CCCCCCCCCCC..  ....CC...CC....  ..CCCCCCCCCCC..  ...............  ...............
      ....CC...CC....  ..CCcCCCCCcCC..  ..CCCCCCCCCCC..  ..CCECCCCCECC..  ...............  ......CCC......
      ....CC...CC....  ..CCCCCNCCCCC..  ..CCECCCCCECC..  ..CCCCCNCCCCC..  .....ccccc.....  ....ccccccc....
      ..CCCCCCCCCCC..  ..CCCCCNCCCCC..  ..CCCCCNCCCCC..  ..CCCCCCCCCCC..  ..CCCCCCCCCCC..  ..CCCCCCCCCCC..
      ..CCcCCCCCcCC..  ...CCCCNCCCC...  ..CCCCCCCCCCC..  ...CCCCCCCCC...  ..CCcCCCCCcCC..  ..CCcCCCCCcCC..
      ..CCCCCNCCCCC..  ...CCCCCCCWWW..  ...CCCCCCCCCWWW  ...CCCCCCCWWW..  ..CCCCCNCCCCC..  ..CCCCCNCCCCC..
      ..CCCCCCCCCCC..  ....CCCCCCCWW..  ..cCCCCCCCCcWW.  ....CCCCCCCWWcc  ..CCCCCCCCCCC..  ..CCCCCCCCCCC..
      ccccc.....ccccc  ....ccc.ccc....  ..cccc..cccc...  ....ccc........  ..cCCCCCCCCWWW.  ..cCCCCCCCCWWW.
    `),
  },
};
