/* What the phone and the web say to each other about shop drawings.
   Framework free: the same file is copied into the phone app.

   GET   /api/mobile/jobs/:job/shop-drawings                    → { drawings: DrawingCard[] }
   POST  /api/mobile/jobs/:job/shop-drawings                    { id, sketchDocumentId? } → { drawing: DrawingDTO }
         (id is minted by the phone, so a retry doesn't make a second drawing)
   GET   /api/mobile/jobs/:job/shop-drawings/:drawing           → { drawing: DrawingDTO }
   PATCH /api/mobile/jobs/:job/shop-drawings/:drawing           { pieces, note, version } → { drawing: DrawingDTO }
         409 { error, drawing } when someone saved first: the phone takes theirs and says so
   POST  /api/mobile/jobs/:job/shop-drawings/:drawing/shared    → { drawing: DrawingDTO }
   DELETE /api/mobile/jobs/:job/shop-drawings/:drawing          → { ok: true }
   GET   /api/mobile/jobs/:job/shop-drawings/:drawing/pdf       → application/pdf, one page a piece
   POST  /api/mobile/jobs/:job/shop-drawings/:drawing/read      → { drawing: DrawingDTO, said }
         Tiff reads the sketch's photo into a drawing with no pieces yet. 422 { error } when she can't,
         409 { error, drawing } when it has pieces already
*/
import type { Piece } from "./types";

export type DrawingDTO = {
  id: string;
  jobUuid: string;
  pieces: Piece[];
  note: string;
  /** A signed link to the sketch photo, when the drawing has one. */
  sketchUrl: string | null;
  sharedAt: string | null;
  /** The drawing as it was when last shared, to say "Changed since you shared it". */
  sharedState: string | null;
  version: number;
  updatedAt: string;
};

export type DrawingCard = {
  id: string;
  pieceCount: number;
  toCheck: number;
  sharedAt: string | null;
  changedSinceShared: boolean;
  updatedAt: string;
};
