import { ProposalWorkspace } from "./proposal-workspace";

export default async function RedistributionPage({
  searchParams,
}: {
  searchParams: Promise<{ proposal?: string | string[] }>;
}) {
  const { proposal } = await searchParams;
  return <ProposalWorkspace initialProposal={typeof proposal === "string" ? proposal : undefined} />;
}
