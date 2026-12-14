import { findJobs, type BookCompany, type BookJob, type JobBook } from "../find-job";
import { nameAlike, soundOf, wordAlike } from "../sounds";
import { placeAlike, keptPlace, saidPlace } from "../place";

/* FAKE DATA ONLY. Invented clients, streets and suburbs in the shapes of the
   real misses (a builder heard with an apostrophe, a surname run together and
   a first name said short, a street and suburb heard a vowel or two out). */

const co = (uuid: string, name: string, parentUuid: string | null = null, address: string | null = null): BookCompany => ({ uuid, name, parentUuid, address });
const job = (uuid: string, number: string, address: string, status: string, companyUuid: string, date: string, description = ""): BookJob => ({
  uuid, number, address, status, companyUuid, date: `${date} 00:00:00`, description,
});

const book: JobBook = {
  companies: [
    co("c-rivers", "Rivers Building"),
    co("c-sam", "Samantha Du Pont"),
    co("c-con", "Lorem Construct"),
    co("c-cellar", "Ipsum Cellars (Head Office)"),
    co("c-cellar-a", "Ipsum Cellars - Sampleton", "c-cellar"),
    co("c-cellar-b", "Ipsum Cellars - Dolorton", "c-cellar"),
    co("c-dolor", "Dolor Developments"),
    co("c-other", "Ben Amet"),
  ],
  jobs: [
    job("j1", "1001", "40 Lorem St\nSampleton NSW 2000", "Work Order", "c-rivers", "2026-04-01", "outdoor unit"),
    job("j2", "1002", "59 Amet Avenue\nExampleton NSW 2101", "Work Order", "c-rivers", "2026-08-20"),
    job("j3", "1003", "37 The Ridge\nCastleton NSW 2068", "Quote", "c-rivers", "2026-11-26"),
    job("j4", "1004", "5 Old Rd\nGlebeton NSW 2037", "Completed", "c-rivers", "2026-04-02"),
    job("j5", "1005", "2/26 Kudgong Street\nLoremvale NSW 2088", "Quote", "c-sam", "2026-11-27", "split system replacement"),
    job("j6", "1006", "31/26 Kudgong St, Loremvale NSW 2088", "Work Order", "c-con", "2026-10-29"),
    job("j7", "1007", "15/26 Kudgong Street\nLoremvale NSW 2088", "Completed", "c-con", "2026-02-08"),
    job("j8", "1008", "65 Lorem St\nAnnatown NSW 2038", "Completed", "c-other", "2026-11-24"),
    job("j9", "1009", "233 Ipsum St,\nSampleton NSW 2010", "Completed", "c-cellar-a", "2026-11-23", "AC issue"),
    job("j10", "1010", "233 Ipsum St,\nSampleton NSW 2010", "Work Order", "c-cellar-a", "2026-11-20", "6 monthly service"),
    job("j11", "1011", "45A Spot St,\nExampleton NSW", "Work Order", "c-cellar-b", "2026-11-20", "6 monthly service"),
    job("j12", "1012", "1/54A Point Road\nPointville NSW 2027", "Quote", "c-dolor", "2026-05-08", "New project"),
    job("j13", "1013", "68 Gerard Street\nAlexton NSW 2015", "Unsuccessful", "c-dolor", "2026-05-18"),
    job("j14", "1014", "10 Loremview St\nWaverton NSW 2024", "Completed", "c-other", "2026-01-28"),
  ],
};

describe("how names sound", () => {
  it("hears a street a vowel out as the same", () => {
    expect(soundOf("Koodgong")).toBe(soundOf("Kudgong"));
    expect(soundOf("Lorrem")).toBe(soundOf("Lorem"));
  });
  it("takes a short first name for the long one", () => {
    expect(wordAlike("sam", "samantha")).toBeGreaterThanOrEqual(0.8);
    expect(wordAlike("samanta", "samantha")).toBeGreaterThanOrEqual(0.9);
  });
  it("matches a name with an apostrophe, run together, or a letter out", () => {
    expect(nameAlike("Rivers's building", "Rivers Building")).toBeGreaterThanOrEqual(0.9);
    expect(nameAlike("Sam DuPont", "Samantha Du Pont")).toBeGreaterThanOrEqual(0.7);
    expect(nameAlike("Samanta Dupont", "Samantha Du Pont")).toBeGreaterThanOrEqual(0.8);
    expect(nameAlike("Dolor development", "Dolor Developments")).toBeGreaterThanOrEqual(0.85);
  });
  it("never matches on a generic word alone", () => {
    expect(nameAlike("Building", "Rivers Building")).toBe(0);
    expect(nameAlike("Amet Building", "Rivers Building")).toBe(0);
  });
  it("takes a surname alone, but not against another first name", () => {
    expect(nameAlike("Du Pont", "Samantha Du Pont")).toBeGreaterThanOrEqual(0.6);
    expect(nameAlike("Ben Du Pont", "Samantha Du Pont")).toBe(0);
  });
  it("never takes a business said for a client kept by a first name it only sounds like (bug 186)", () => {
    expect(nameAlike("Bill and Kath Early Learning", "William")).toBe(0);
    expect(nameAlike("Bill and Kath Early Learning", "Katherine")).toBe(0);
    expect(nameAlike("Bill and Kath Early Learning", "William Andrews")).toBe(0);
    expect(nameAlike("Bill and Kath Early Learning", "Katherine Building")).toBe(0);
    /* spelt the same it still counts, and a first name said short among fewer words left over */
    expect(nameAlike("Sam Lorem", "Sam")).toBeGreaterThanOrEqual(0.6);
    expect(nameAlike("Sam Du Pont Sampleton", "Samantha Du Pont")).toBeGreaterThanOrEqual(0.6);
  });
});

describe("where a job is, as said", () => {
  it("reads a unit said out loud", () => {
    expect(saidPlace("Unit 2 of 26, Kaggon Street, Lorrem Vale")).toMatchObject({ unit: "2", number: "26", street: "kaggon", suburb: "lorrem vale" });
    expect(saidPlace("2/26 Kudgong St Loremvale")).toMatchObject({ unit: "2", number: "26", street: "kudgong" });
    expect(saidPlace("Lorem Street")).toMatchObject({ street: "lorem", number: "" });
    expect(saidPlace("Loremvale")).toMatchObject({ loose: "loremvale" });
  });
  it("finds a street heard wrong when the number and suburb agree", () => {
    const kept = keptPlace("2/26 Kudgong Street\nLoremvale NSW 2088");
    expect(placeAlike(saidPlace("Unit 2 of 26, Kaggon Street, Lorrem Vale")!, kept)).toBeGreaterThanOrEqual(0.8);
    expect(placeAlike(saidPlace("26 Koodgong Street Loremvale")!, kept)).toBeGreaterThanOrEqual(0.8);
  });
  it("never takes another number or another unit", () => {
    const kept = keptPlace("2/26 Kudgong Street\nLoremvale NSW 2088");
    expect(placeAlike(saidPlace("28 Kudgong St Loremvale")!, kept)).toBe(0);
    expect(placeAlike(saidPlace("3/26 Kudgong St Loremvale")!, kept)).toBe(0);
  });
  it("doesn't take a street that only holds the word", () => {
    expect(placeAlike(saidPlace("Lorem St")!, keptPlace("10 Loremview St\nWaverton NSW 2024"))).toBe(0);
  });
});

describe("findJobs", () => {
  it("finds the job by its address when the client is heard wrong", () => {
    const f = findJobs(book, { client: "Rover", place: "40 Lorem Street, Sampleton" });
    expect(f.best?.number).toBe("1001");
    expect(f.best?.by).toContain("address");
  });
  it("finds it by client and address together, ahead of the client's other jobs", () => {
    const f = findJobs(book, { client: "Rivers's building", place: "40 Lorem Street, Sampleton" });
    expect(f.best?.number).toBe("1001");
    expect(f.best?.by).toEqual(expect.arrayContaining(["client", "address"]));
  });
  it("offers a client's open jobs to pick from when nothing narrows them", () => {
    const f = findJobs(book, { client: "Rivers Building" });
    expect(f.best).toBeNull();
    expect(f.jobs.slice(0, 3).map((j) => j.number).sort()).toEqual(["1001", "1002", "1003"]);
  });
  it("takes the open job on a street said alone", () => {
    expect(findJobs(book, { place: "Lorem St" }).best?.number).toBe("1001");
  });
  it("finds a misheard name and street", () => {
    expect(findJobs(book, { client: "Sam Dupont" }).best?.number).toBe("1005");
    expect(findJobs(book, { client: "Samanta Du Pont", place: "Unit 2 of 26 Kaggon Street Lorrem Vale" }).best?.number).toBe("1005");
    expect(findJobs(book, { place: "Unit 2 of 26 Kaggon Street Lorrem Vale" }).best?.number).toBe("1005");
  });
  it("keeps a client's sites apart and takes the site's open job", () => {
    const f = findJobs(book, { client: "Ipsum Cellars Sampleton" });
    expect(f.best?.number).toBe("1010");
    expect(f.best?.alsoHere).toContain("1009");
  });
  it("takes a number said", () => {
    expect(findJobs(book, { number: "#1004" }).best?.number).toBe("1004");
  });
  it("finds an open job by its work alone", () => {
    expect(findJobs(book, { work: "split system" }).best?.number).toBe("1005");
  });
  it("puts a quote that went nowhere last", () => {
    expect(findJobs(book, { client: "Dolor Developments" }).best?.number).toBe("1012");
  });
  it("says which customers the name is", () => {
    expect(findJobs(book, { client: "Sam Du Pont" }).customers[0]).toMatchObject({ uuid: "c-sam", openJobs: ["1005"] });
    expect(findJobs(book, { client: "Nobody Atall" }).customers).toEqual([]);
  });
  it("gives each open job at one place its own row, and takes none of them when none is clearly meant", () => {
    /* FAKE DATA ONLY: a shop with a maintenance Work Order left open for years, another this year, and one made today */
    const shop: JobBook = {
      companies: [{ uuid: "c-shop", name: "Amet Salon", parentUuid: null }],
      jobs: [
        { uuid: "s1", number: "2001", address: "7 Tempor St\nSampleton NSW 2095", status: "Work Order", companyUuid: "c-shop", date: "2024-08-23 00:00:00", description: "Annual Maintenance - Bi Monthly" },
        { uuid: "s2", number: "2002", address: "7 Tempor Street\nSampleton NSW 2095", status: "Work Order", companyUuid: "c-shop", date: "2026-02-20 00:00:00", description: "Annual maintenance service" },
        { uuid: "s3", number: "2003", address: "7 Tempor Street\nSampleton NSW 2095", status: "Work Order", companyUuid: "c-shop", date: "2026-12-07 00:00:00", description: null },
        { uuid: "s4", number: "2004", address: "Unit 1/7 Tempor St\nSampleton NSW 2095", status: "Completed", companyUuid: "c-shop", date: "2026-08-04 00:00:00", description: "AC not heating" },
        { uuid: "s5", number: "2005", address: "7 Tempor St\nSampleton NSW 2095", status: "Completed", companyUuid: "c-shop", date: "2025-01-15 00:00:00", description: "Service" },
      ],
    };
    const f = findJobs(shop, { place: "7 Tempor Street, Sampleton", work: "check out an issue" });
    expect(f.best).toBeNull();
    expect(f.jobs.filter((j) => j.open).map((j) => j.number).sort()).toEqual(["2001", "2002", "2003"]);
    expect(f.jobs.flatMap((j) => j.alsoHere)).toContain("2005");
    expect(f.jobs.find((j) => j.number === "2001")?.work).toBe("Annual Maintenance - Bi Monthly");
    /* its number said, it's that one */
    expect(findJobs(shop, { number: "2002", place: "7 Tempor St" }).best?.number).toBe("2002");
  });
});
