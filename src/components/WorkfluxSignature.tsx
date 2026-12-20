import logoCi from "@/assets/logo-workflux.png";

export function WorkfluxSignature() {
  return (
    <div className="mb-8 flex items-center gap-3 text-white">
      <img src={logoCi} alt="Workflux" className="h-[52px] w-[52px] scale-[1.85] pointer-events-none" />
      <strong aria-hidden="true" className="text-[clamp(34px,6vw,44px)] tracking-[-.055em] leading-none">Workflux</strong>
    </div>
  );
}
