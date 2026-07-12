import { AgentOrder } from "@/components/agent/agent-order";

export const metadata = {
  title: "Agent",
  description: "Talk to the nowww AI agent to order anything in one message.",
};

export default function AgentPage() {
  return <AgentOrder />;
}
