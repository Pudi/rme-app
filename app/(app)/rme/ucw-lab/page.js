import { requirePage } from "@/lib/guard";
import UcwSimulationLab from "@/components/cws/UcwSimulationLab";

export const metadata = { title: "UCW Simulation Lab - RME NOTOPURO" };

export default async function Page() {
  await requirePage("svc.rekam_medis.worklist");
  return <UcwSimulationLab />;
}
