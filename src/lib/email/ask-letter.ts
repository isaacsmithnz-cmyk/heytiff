import {
  renderLetter,
  escapeHtml,
  type Letter,
} from "@/lib/brand/auth0/email-shell";
import { brandAssets } from "@/lib/brand/auth0/assets";

/* THE LETTER A JOB'S ASKS LEAVE IN (join 3, slice 3: Ask the architect).
   The same envelope as the documents' (documents-letter.ts has the
   argument): the message is the person's, as typed, paragraph for paragraph
   and line for line, escaped here because the shell interpolates body copy
   raw; the footnote says who a reply reaches, because the letter comes from
   an address nobody reads. */

export function askLetter(input: {
  baseUrl: string;
  business: string | null;
  sender: string | null;
  message: string;
}): string {
  const business = input.business?.trim() || null;
  const sender = input.sender?.trim() || null;
  const paragraphs = input.message
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => escapeHtml(p).replace(/\n/g, "<br />"));
  const letter: Letter = {
    preheader: business
      ? `Questions from ${escapeHtml(business)}.`
      : "Questions on the job.",
    heading: business
      ? `Questions from ${escapeHtml(business)}`
      : "Questions on the job",
    body: paragraphs,
    footnotes: [
      sender
        ? `Reply to this email to reach ${escapeHtml(sender)}.`
        : "Reply to this email to reach the person who sent it.",
    ],
  };
  return renderLetter(letter, brandAssets(input.baseUrl));
}
