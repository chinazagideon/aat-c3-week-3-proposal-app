import { useCallback, useEffect } from "react";
import { useConfirm } from "@/components/ui/confirm";

/** How many places on the page hold something that isn't saved. */
let unsavedPlaces = 0;
/** They already agreed to lose it, so the browser needn't ask as well. */
let leaving = false;

/** Makes the app and the browser ask before going somewhere while something would be lost. */
export function useUnsavedWarning(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!leaving) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    unsavedPlaces += 1;
    return () => {
      window.removeEventListener("beforeunload", warn);
      unsavedPlaces -= 1;
    };
  }, [unsaved]);
}

export const hasUnsaved = () => unsavedPlaces > 0;

/** Loads another page without the browser's own question. Ask with useConfirmLeaving first. */
export function leaveTo(path: string) {
  leaving = true;
  window.location.assign(path);
}

/** True straight away when nothing would be lost. The browser only asks when the whole page goes, not within the app. */
export function useConfirmLeaving() {
  const confirm = useConfirm();
  return useCallback(async () => {
    if (!hasUnsaved()) return true;
    return confirm({
      title: "Leave without saving?",
      body: <p>Your changes will be lost.</p>,
      confirmLabel: "Leave without saving",
      cancelLabel: "Keep editing",
      tone: "danger",
    });
  }, [confirm]);
}
