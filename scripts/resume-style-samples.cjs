/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Writes one sample resume PDF per style, for the previews in the profile
 * page's "Select resume style" popup. After changing a style or adding one:
 *
 *   node scripts/resume-style-samples.cjs <out dir>
 *   pdftoppm -r 96 -f 1 -l 1 -png -singlefile <out dir>/<id>.pdf public/resume-styles/<id>
 */
const fs = require("fs");
const path = require("path");
const { buildResumePdf, RESUME_TEMPLATES } = require("../lib/rb5/pdf.cjs");

const sample = {
  contact: {
    full_name: "Jordan Sample",
    email: "jordan.sample@example.com",
    phone: "+1 555 010 0123",
    location: "Chicago, IL",
    linkedin: "linkedin.com/in/jordan-sample",
  },
  headline_role: "Product Manager",
  summary:
    "Product manager with nine years of experience taking business software from first idea to launch. Works closely with design, engineering and sales, and turns customer research into clear, well-paced roadmaps.",
  experience: [
    {
      role: "Senior Product Manager",
      company: "Example Software",
      start: "2021-03",
      end: "",
      location: "Chicago, IL",
      bullets: [
        "Lead a team of twelve across two product lines",
        "Set the roadmap for a billing platform used by 400 companies",
        "Introduced monthly customer interviews to guide priorities",
      ],
    },
    {
      role: "Product Manager",
      company: "Sample Systems",
      start: "2018-01",
      end: "2021-02",
      location: "Chicago, IL",
      bullets: [
        "Launched a mobile app from prototype to first release",
        "Worked with support to remove the most common complaints",
      ],
    },
    {
      role: "Business Analyst",
      company: "Placeholder Group",
      start: "2015-06",
      end: "2017-12",
      location: "Milwaukee, WI",
      bullets: [
        "Documented processes for the finance and sales teams",
        "Built the weekly reports used by senior management",
      ],
    },
  ],
  education: [
    {
      degree: "BSc Business Administration",
      school: "Sample State University",
      start: "2011-09",
      end: "2015-05",
    },
  ],
  skill_groups: [
    {
      category: "Skills",
      skills: [
        "Product Strategy",
        "Roadmapping",
        "User Research",
        "Data Analysis",
        "Team Leadership",
        "Agile Delivery",
      ],
    },
  ],
  certifications: [
    { name: "Certified Scrum Product Owner", date: "2019" },
    { name: "Project Management Professional", date: "2020" },
  ],
};

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("Usage: node scripts/resume-style-samples.cjs <out dir>");
  fs.mkdirSync(out, { recursive: true });
  for (const { id } of RESUME_TEMPLATES) {
    const pdf = await buildResumePdf(sample, id);
    fs.writeFileSync(path.join(out, `${id}.pdf`), Buffer.from(pdf.file, "base64"));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
