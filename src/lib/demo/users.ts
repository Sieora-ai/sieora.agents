export const DEMO_USERS = [
  {
    email: "demo@sieora.example",
    name: "Sieora demo",
    tenants: ["goflow-bpo", "sample-practice"],
    blurb: "Both tenants, so you can see the data stay separate",
  },
  {
    email: "ops@goflowbpo.example",
    name: "GoFlow BPO operator",
    tenants: ["goflow-bpo"],
    blurb: "GoFlow BPO only",
  },
  {
    email: "books@samplepractice.example",
    name: "Practice bookkeeper",
    tenants: ["sample-practice"],
    blurb: "Sample Accounting Practice only",
  },
] as const;
