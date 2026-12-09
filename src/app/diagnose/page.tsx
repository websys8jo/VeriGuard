import { FilterBar } from "@/components/FilterBar";
import { DiagnoseView } from "@/components/p3/DiagnoseView";

export default function DiagnosePage() {
  return (
    <div className="flex h-[calc(100vh-56px)] flex-col">
      <FilterBar />
      <div className="min-h-0 flex-1 overflow-hidden">
        <DiagnoseView />
      </div>
    </div>
  );
}
