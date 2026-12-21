import { Billing, type Query } from "@/components/billing/view";
import { requireAdmin } from "../../lib/session";
import { Console } from "../console";

export default async function BillingPage({ searchParams }: { searchParams: Promise<Query> }) {
  const admin = await requireAdmin("billing");
  return <Console section="Billing" admin={admin}><Billing query={await searchParams} admin /></Console>;
}
