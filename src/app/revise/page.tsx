import { FilterBar } from "@/components/FilterBar";
import { ReviseView } from "@/components/p4/ReviseView";

export default function RevisePage() {
  return (
    <div className="flex h-[calc(100vh-56px)] flex-col">
      <FilterBar mode="p4" />
      <div className="min-h-0 flex-1 overflow-hidden">
        <ReviseView />
      </div>
    </div>
  );
}
