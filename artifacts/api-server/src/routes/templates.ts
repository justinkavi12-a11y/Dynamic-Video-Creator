import { Router, type IRouter } from "express";

const router: IRouter = Router();

const TEMPLATES = [
  {
    id: "classic-white",
    name: "Classic White",
    description: "Clean white background with bold colored bars",
    preview: "📊",
    barStyle: "rounded",
    fontStyle: "Inter Bold",
    backgroundStyle: "white",
  },
  {
    id: "dark-studio",
    name: "Dark Studio",
    description: "Cinematic dark background for dramatic effect",
    preview: "🎬",
    barStyle: "sharp",
    fontStyle: "Bebas",
    backgroundStyle: "dark",
  },
  {
    id: "neon-glow",
    name: "Neon Glow",
    description: "Vibrant neon colors on dark background",
    preview: "✨",
    barStyle: "glow",
    fontStyle: "Orbitron",
    backgroundStyle: "dark-neon",
  },
  {
    id: "magazine",
    name: "Magazine",
    description: "Editorial style with strong typography",
    preview: "📰",
    barStyle: "flat",
    fontStyle: "Playfair",
    backgroundStyle: "cream",
  },
  {
    id: "minimal",
    name: "Minimal",
    description: "Ultra clean design with thin bars",
    preview: "⬜",
    barStyle: "thin",
    fontStyle: "Light",
    backgroundStyle: "light-gray",
  },
  {
    id: "bold-colors",
    name: "Bold Colors",
    description: "High contrast colorful bars with strong outlines",
    preview: "🎨",
    barStyle: "thick-outline",
    fontStyle: "Black",
    backgroundStyle: "white",
  },
];

router.get("/templates", async (_req, res): Promise<void> => {
  res.json(TEMPLATES);
});

export default router;
