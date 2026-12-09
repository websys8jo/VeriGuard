import { FilterBar } from "@/components/FilterBar";
import { RulesView } from "@/components/p1/RulesView";

export default function RulesPage() {
  return (
    <div className="flex h-[calc(100vh-56px)] flex-col">
      <FilterBar mode="p1" />
      <div className="min-h-0 flex-1 overflow-hidden">
        <RulesView />
      </div>
    </div>
  );
}
