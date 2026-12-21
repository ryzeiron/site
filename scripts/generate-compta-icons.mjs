// Genere les icones de PokeDel Compta depuis public/logo.png (a lancer une fois)
import sharp from "sharp";

for (const size of [192, 512]) {
  const inner = Math.round(size * 0.78);
  const logo = await sharp("public/logo.png")
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 4, background: "#0b1240" },
  })
    .composite([{ input: logo, gravity: "center" }])
    .png()
    .toFile(`public/compta/icon-${size}.png`);
  console.log(`public/compta/icon-${size}.png`);
}
