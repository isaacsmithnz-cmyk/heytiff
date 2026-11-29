/* TIFF READS WHATEVER PAPER SHE'S GIVEN (Isaac, 29 November 2026, after a
   BYD's purchase contract on New vehicle came back blank because it wasn't a
   rego certificate: "Ideally, any document should be read. If information on
   there matches fields that she can fill it should work").

   Every reader's prompt used to end "if this is not that kind of document at
   all, return null for every field", so the right facts on the wrong paper
   were thrown away. Each prompt now names the paper it USUALLY is and ends
   with this: a field is filled from whatever paper shows it, but only with
   what the paper says of the reader's own SUBJECT. Told only "exactly what
   the field asks for", Haiku read the BYD's contract as a rego renewal with
   the dealer as the road authority and the car's price as the rego, and as a
   service with the purchase as the work; told the subject, it doesn't. The
   person still checks the draft before anything is saved. */
export const anyPaper = (subject: string): string =>
  `Whatever this paper is, the kind named above or any other, fill each field with what it ` +
  `clearly shows of ${subject}, and leave the rest blank. Never leave a field blank only ` +
  `because the paper is another kind; never fill one from something else the paper is ` +
  `about (another party's name, another price, another thing's dates).`;
