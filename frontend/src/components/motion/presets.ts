export const CAMPUS_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const CAMPUS_SPRING = {
  type: "spring" as const,
  stiffness: 320,
  damping: 28,
  mass: 0.85,
};

export const cardHoverMotion = {
  whileHover: { y: -2 },
  whileTap: { scale: 0.99 },
  transition: { duration: 0.16, ease: CAMPUS_EASE },
};

export const drawerSlideVariants = {
  hidden: { opacity: 0, x: 24 },
  visible: { opacity: 1, x: 0, transition: { duration: 0.2, ease: CAMPUS_EASE } },
  exit: { opacity: 0, x: 20, transition: { duration: 0.15 } },
};
