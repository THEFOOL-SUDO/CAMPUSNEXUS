import React from "react";

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
}> = ({ icon, title, description, action, secondaryAction }) => (
  <div className="rounded-2xl border border-dashed border-[#C7D8CD] bg-gradient-to-b from-[#FAFDFB] to-[#F3F8F5] py-10 px-6 text-center">
    <div className="mx-auto w-12 h-12 rounded-2xl bg-[#C8F169]/35 border border-[#A7D83B]/40 text-[#0F5132] flex items-center justify-center mb-3 shadow-sm">
      {icon}
    </div>
    <h3 className="text-sm font-bold text-[#17211C]">{title}</h3>
    <p className="mt-1.5 text-xs text-[#586962] max-w-md mx-auto leading-relaxed">{description}</p>
    {(action || secondaryAction) && (
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {action}
        {secondaryAction}
      </div>
    )}
  </div>
);
