/**
 * Fictional seed data for Docket (M1 scope): administrator, clients, matters, key dates, tasks,
 * notes and their activity history. Documents, document requests and signature requests are
 * seeded in later milestones, once the storage and workflow code that creates them exists.
 *
 * Re-runnable: records are created once and skipped on later runs (activity is append-only).
 * Times are UTC; the comments show Pristina local time (UTC+1 in December).
 */
import { config } from "dotenv";
import { hash } from "@node-rs/argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import type { MatterPriority, MatterStatus } from "../src/generated/prisma/enums";
import { databasePoolConfig } from "../src/server/db-config";

config({ path: ".env.local", quiet: true });

const connectionString = process.env.DATABASE_URL;
const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? "eleanor.vance@valehart.example").toLowerCase();
const adminPassword = process.env.SEED_ADMIN_PASSWORD;

if (!connectionString) throw new Error("DATABASE_URL is not set");
if (!adminPassword || adminPassword.length < 12) {
  throw new Error("SEED_ADMIN_PASSWORD must be set (at least 12 characters)");
}

// Same connection settings as the app: with DATABASE_SSL_CA (Supabase) the connection always uses
// TLS verified against that CA; local Docker needs no TLS.
const db = new PrismaClient({ adapter: new PrismaPg(databasePoolConfig()) });

/** UTC instant from a Pristina wall-clock time in December (UTC+1). */
const at = (isoLocal: string) => new Date(`${isoLocal}+01:00`);
const day = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

type SeedClient = {
  key: string;
  name: string;
  contactName: string;
  contactTitle: string;
  email: string;
  phone: string;
  address: string;
};

const clients: SeedClient[] = [
  {
    key: "northstar",
    name: "Northstar Properties Ltd.",
    contactName: "Alistair Finch",
    contactTitle: "General Counsel",
    email: "a.finch@northstar.example",
    phone: "+44 20 7946 0821",
    address: "42 Bishopsgate, London EC2N 4AH",
  },
  {
    key: "halcyon",
    name: "Halcyon Foods Ltd.",
    contactName: "Priya Raman",
    contactTitle: "Head of Legal",
    email: "p.raman@halcyonfoods.example",
    phone: "+44 20 7946 0344",
    address: "18 Leman Street, London E1 8EN",
  },
  {
    key: "brightwell",
    name: "Brightwell Studio Ltd.",
    contactName: "Tom Okafor",
    contactTitle: "Managing Director",
    email: "t.okafor@brightwell.example",
    phone: "+44 20 7946 0912",
    address: "7 Shoreditch High Street, London E1 6PG",
  },
  {
    key: "okoro",
    name: "Okoro & Daughters",
    contactName: "Ngozi Okoro",
    contactTitle: "Owner",
    email: "n.okoro@okorodaughters.example",
    phone: "+44 20 7946 0567",
    address: "3 Coldharbour Lane, London SE5 9NR",
  },
];

type SeedMatter = {
  reference: string;
  title: string;
  client: string;
  practiceArea: string;
  status: MatterStatus;
  priority: MatterPriority;
  openedOn: string;
  description?: string;
  keyDates?: { label: string; date: string; isDeadline?: boolean }[];
  tasks?: { title: string; dueOn?: string; createdAt: string; completedAt?: string }[];
  notes?: { body: string; createdAt: string }[];
};

const matters: SeedMatter[] = [
  {
    reference: "MAT-2026-014",
    title: "Commercial Lease Agreement",
    client: "northstar",
    practiceArea: "Commercial Real Estate",
    status: "OPEN",
    priority: "HIGH",
    openedOn: "2026-11-04",
    description:
      "Drafting, negotiation, and execution of a 10-year institutional commercial head lease for Northstar Properties Ltd. covering Levels 4–6 at 42 Bishopsgate. Key terms include a five-year upward-only CPI-capped rent review, tenant break option at year five, and bespoke landlord fit-out reinstatement covenants.",
    keyDates: [
      { label: "Completion deadline", date: "2026-12-22", isDeadline: true },
      { label: "Term start", date: "2027-01-01" },
    ],
    tasks: [
      {
        title: "Confirm final engrossment schedule with Landlord Counsel",
        dueOn: "2026-12-16",
        createdAt: "2026-12-10T10:00:00",
      },
      {
        title: "Verify SDLT return & completion statement",
        dueOn: "2026-12-20",
        createdAt: "2026-12-10T10:05:00",
      },
      {
        title: "Complete Northstar corporate authority check",
        dueOn: "2026-12-12",
        createdAt: "2026-12-05T09:30:00",
        completedAt: "2026-12-12T16:20:00",
      },
    ],
    notes: [
      {
        body: "Client confirmed board resolution approving 10-year lease term and £250k rent deposit deed.",
        createdAt: "2026-12-11T11:15:00",
      },
      {
        body: "Landlord’s solicitors accepted our revised cap on service charge increases (CPI + 1.5% max). Clean engrossment circulated for execution.",
        createdAt: "2026-12-15T17:40:00",
      },
    ],
  },
  {
    reference: "MAT-2026-013",
    title: "Licence to Assign — Unit 3",
    client: "northstar",
    practiceArea: "Commercial Real Estate",
    status: "OPEN",
    priority: "MEDIUM",
    openedOn: "2026-11-02",
    keyDates: [{ label: "Landlord consent deadline", date: "2027-01-08", isDeadline: true }],
  },
  {
    reference: "MAT-2026-012",
    title: "Supplier Framework Agreement",
    client: "halcyon",
    practiceArea: "Commercial Contracts",
    status: "OPEN",
    priority: "MEDIUM",
    openedOn: "2026-10-27",
    keyDates: [{ label: "Filing deadline", date: "2026-12-18", isDeadline: true }],
  },
  {
    reference: "MAT-2026-011",
    title: "Share Purchase",
    client: "halcyon",
    practiceArea: "Corporate",
    status: "ON_HOLD",
    priority: "HIGH",
    openedOn: "2026-10-20",
    keyDates: [{ label: "Long-stop date", date: "2027-01-10", isDeadline: true }],
  },
  {
    reference: "MAT-2026-010",
    title: "Distribution Agreement Review",
    client: "halcyon",
    practiceArea: "Commercial Contracts",
    status: "OPEN",
    priority: "LOW",
    openedOn: "2026-10-14",
  },
  {
    reference: "MAT-2026-009",
    title: "Senior Hire Employment Contract",
    client: "brightwell",
    practiceArea: "Employment",
    status: "OPEN",
    priority: "LOW",
    openedOn: "2026-10-08",
    keyDates: [{ label: "Start date", date: "2027-01-15", isDeadline: true }],
  },
  {
    reference: "MAT-2026-008",
    title: "Shareholders’ Agreement",
    client: "brightwell",
    practiceArea: "Corporate",
    status: "OPEN",
    priority: "MEDIUM",
    openedOn: "2026-10-01",
  },
  {
    reference: "MAT-2026-007",
    title: "Trademark Registration",
    client: "okoro",
    practiceArea: "Intellectual Property",
    status: "OPEN",
    priority: "MEDIUM",
    openedOn: "2026-09-24",
    keyDates: [{ label: "Opposition period ends", date: "2027-01-30", isDeadline: true }],
  },
  {
    reference: "MAT-2026-006",
    title: "Retail Premises Lease Renewal",
    client: "okoro",
    practiceArea: "Commercial Real Estate",
    status: "OPEN",
    priority: "MEDIUM",
    openedOn: "2026-09-17",
  },
  {
    reference: "MAT-2026-005",
    title: "Website Terms and Privacy Notice",
    client: "brightwell",
    practiceArea: "Commercial Contracts",
    status: "OPEN",
    priority: "LOW",
    openedOn: "2026-09-10",
  },
  {
    reference: "MAT-2026-004",
    title: "Debt Recovery — Unpaid Invoices",
    client: "halcyon",
    practiceArea: "Dispute Resolution",
    status: "OPEN",
    priority: "URGENT",
    openedOn: "2026-09-03",
    keyDates: [{ label: "Letter before action expires", date: "2026-12-23", isDeadline: true }],
  },
  {
    reference: "MAT-2026-003",
    title: "Property Acquisition",
    client: "northstar",
    practiceArea: "Commercial Real Estate",
    status: "CLOSED",
    priority: "LOW",
    openedOn: "2026-08-20",
  },
  {
    reference: "MAT-2026-002",
    title: "Supplier Dispute Mediation",
    client: "okoro",
    practiceArea: "Dispute Resolution",
    status: "OPEN",
    priority: "HIGH",
    openedOn: "2026-08-12",
  },
  {
    reference: "MAT-2026-001",
    title: "Group Restructuring",
    client: "northstar",
    practiceArea: "Corporate",
    status: "OPEN",
    priority: "MEDIUM",
    openedOn: "2026-08-03",
  },
];

async function main() {
  const passwordHash = await hash(adminPassword!, { algorithm: 2 }); // 2 = Argon2id
  const admin = await db.adminUser.upsert({
    where: { email: adminEmail },
    update: {},
    create: { email: adminEmail, name: "Eleanor Vance", passwordHash },
  });

  const clientIds = new Map<string, string>();
  for (const c of clients) {
    const existing = await db.client.findFirst({ where: { name: c.name } });
    const { key, ...data } = c;
    const row = existing ?? (await db.client.create({ data }));
    clientIds.set(key, row.id);
  }

  let created = 0;
  for (const m of matters) {
    if (await db.matter.findUnique({ where: { reference: m.reference } })) continue;
    const openedAt = at(`${m.openedOn}T09:00:00`);

    await db.$transaction(async (tx) => {
      const matter = await tx.matter.create({
        data: {
          reference: m.reference,
          title: m.title,
          description: m.description,
          practiceArea: m.practiceArea,
          status: m.status,
          priority: m.priority,
          openedOn: day(m.openedOn),
          clientId: clientIds.get(m.client)!,
          createdById: admin.id,
          createdAt: openedAt,
        },
      });
      await tx.activityEvent.create({
        data: {
          matterId: matter.id,
          type: "MATTER_CREATED",
          actorType: "ADMIN",
          actorAdminId: admin.id,
          actorLabel: admin.name,
          createdAt: openedAt,
        },
      });
      for (const k of m.keyDates ?? []) {
        await tx.matterKeyDate.create({
          data: {
            matterId: matter.id,
            label: k.label,
            date: day(k.date),
            isDeadline: k.isDeadline ?? false,
          },
        });
      }
      for (const t of m.tasks ?? []) {
        const task = await tx.task.create({
          data: {
            matterId: matter.id,
            title: t.title,
            dueOn: t.dueOn ? day(t.dueOn) : undefined,
            completedAt: t.completedAt ? at(t.completedAt) : undefined,
            createdById: admin.id,
            createdAt: at(t.createdAt),
          },
        });
        const events: { type: "TASK_CREATED" | "TASK_COMPLETED"; createdAt: Date }[] = [
          { type: "TASK_CREATED", createdAt: at(t.createdAt) },
        ];
        if (t.completedAt) events.push({ type: "TASK_COMPLETED", createdAt: at(t.completedAt) });
        for (const e of events) {
          await tx.activityEvent.create({
            data: {
              matterId: matter.id,
              type: e.type,
              actorType: "ADMIN",
              actorAdminId: admin.id,
              actorLabel: admin.name,
              taskId: task.id,
              createdAt: e.createdAt,
            },
          });
        }
      }
      for (const n of m.notes ?? []) {
        await tx.note.create({
          data: {
            matterId: matter.id,
            body: n.body,
            authorId: admin.id,
            createdAt: at(n.createdAt),
          },
        });
        await tx.activityEvent.create({
          data: {
            matterId: matter.id,
            type: "NOTE_ADDED",
            actorType: "ADMIN",
            actorAdminId: admin.id,
            actorLabel: admin.name,
            createdAt: at(n.createdAt),
          },
        });
      }
    });
    created += 1;
  }

  // The next matter reference continues after the highest seeded number. GREATEST keeps a
  // counter that real matters have already advanced (re-running the seed never moves it back).
  const highest = Math.max(...matters.map((m) => Number(m.reference.slice(-3))));
  await db.$executeRaw`
    INSERT INTO matter_reference_counters (year, last_value) VALUES (2026, ${highest})
    ON CONFLICT (year) DO UPDATE
      SET last_value = GREATEST(matter_reference_counters.last_value, EXCLUDED.last_value)`;

  console.log(
    `Seed complete: admin ${admin.email}, ${clients.length} clients, ${created} new matters (${matters.length} total).`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
