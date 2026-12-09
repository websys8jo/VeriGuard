import { FilterBar } from "@/components/FilterBar";
import { ComparePageView } from "@/components/p2/ComparePageView";

export default function ComparePage() {
  return (
    <div className="flex h-[calc(100vh-56px)] flex-col">
      <FilterBar mode="p2" />
      <div className="min-h-0 flex-1 overflow-hidden">
        <ComparePageView />
      </div>
    </div>
  );
}
