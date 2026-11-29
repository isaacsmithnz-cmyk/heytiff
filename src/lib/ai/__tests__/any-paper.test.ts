
import { FINANCE_PROMPT, INVOICE_PROMPT, REGO_CERT_PROMPT, SERVICE_PROMPT, renewalPrompt } from "@/lib/fleet/readers";
import { LICENCE_READ_PROMPT } from "@/lib/staff/licence-readers";
import { WORK_RIGHTS_READ_PROMPT } from "@/lib/staff/work-rights-readers";
import { orgCredPrompt } from "@/lib/org/cred-readers";
import { readFileSync } from "fs";
import { join } from "path";

/* Isaac, 29 November 2026: "Ideally, any document should be read. If
   information on there matches fields that she can fill it should work." */
describe("every reader fills what any paper shows", () => {
  const prompts: Record<string, string> = {
    rego: REGO_CERT_PROMPT,
    finance: FINANCE_PROMPT,
    invoice: INVOICE_PROMPT,
    service: SERVICE_PROMPT,
    renewalRego: renewalPrompt("rego"),
    renewalInsurance: renewalPrompt("insurance"),
    renewalCtp: renewalPrompt("ctp"),
    licence: LICENCE_READ_PROMPT,
    workRights: WORK_RIGHTS_READ_PROMPT,
    orgInsurance: orgCredPrompt("insurance"),
    orgLicence: orgCredPrompt("licence"),
  };
  it.each(Object.entries(prompts))("%s ends by filling what it can", (_name, p) => {
    expect(p).toMatch(/Never leave a field blank only because the paper is another kind; never fill one from something else the paper is about \(another party's name, another price, another thing's dates\)\.$/);
    expect(p).not.toMatch(/at all, (return null|leave every field)/);
  });
  it("the fuel docket's reader too", () => {
    const src = readFileSync(join(process.cwd(), "src/app/actions/fleet-ai.ts"), "utf8");
    expect(src).toContain('"than a blank one. " + anyPaper("fuel bought")');
    expect(src).not.toMatch(/not a fuel receipt at all/);
  });
});
