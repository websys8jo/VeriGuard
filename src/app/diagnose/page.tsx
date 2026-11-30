import { FilterBar } from "@/components/FilterBar";
import { DiagnoseView } from "@/components/p3/DiagnoseView";

export default function DiagnosePage() {
  return (
    <div className="flex h-full flex-col">
      <FilterBar />
      <div className="flex-1 overflow-hidden">
        <DiagnoseView />
      </div>
    </div>
  );
}
