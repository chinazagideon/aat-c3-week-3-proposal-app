import { useEffect } from "react";

/** How many places on the page hold something that isn't saved. */
let unsavedPlaces = 0;

/** Makes the browser ask before closing or reloading while something would be lost. */
export function useUnsavedWarning(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    unsavedPlaces += 1;
    return () => {
      window.removeEventListener("beforeunload", warn);
      unsavedPlaces -= 1;
    };
  }, [unsaved]);
}

/** For a link's onNavigate. The browser only asks when the whole page goes, not when moving within the app. */
export function askBeforeLeaving(event: { preventDefault: () => void }) {
  if (unsavedPlaces > 0 && !window.confirm("Leave without saving? Your changes will be lost.")) event.preventDefault();
}
