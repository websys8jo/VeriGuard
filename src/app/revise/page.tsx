import { FilterBar } from "@/components/FilterBar";
import { ReviseView } from "@/components/p4/ReviseView";

export default function RevisePage() {
  return (
    <div className="flex h-full flex-col">
      <FilterBar />
      <div className="flex-1 overflow-hidden">
        <ReviseView />
      </div>
    </div>
  );
}
