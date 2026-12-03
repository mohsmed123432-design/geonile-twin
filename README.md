# GEONILE TWIN // Integrated Geomatics & GeoAI Platform
### منصة جيو-نايل للتوأم الرقمي والجيوماتكس الذكية

![React](https://img.shields.io/badge/React-19-2563EB?style=flat-square&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-0284C7?style=flat-square&logo=typescript)
![Three.js](https://img.shields.io/badge/Three.js-WebGL2-059669?style=flat-square&logo=threedotjs)
![SGP4](https://img.shields.io/badge/Orbital-SGP4%20satellite.js-0D9488?style=flat-square)
![CRS](https://img.shields.io/badge/CRS-WGS--84%20%7C%20UTM%2036N-475569?style=flat-square)

**GEONILE TWIN** is an interactive, real-time 3D Geomatics, Satellite Earth Observation, Airborne LiDAR, and Urban Digital Twin engineering platform focused on the **Greater Cairo / Giza Nile Corridor (`30.0131° N, 31.2089° E | UTM Zone 36N`)**.

Built with zero external API keys required — ready for live academic presentation and one-click GitHub Pages deployment.

---

## Connected 4-Stage Geomatics & GeoAI Pipeline
## مسار العمل الهندسي المتكامل (٤ مراحل متصلة)

| Stage | Workspace | Arabic Title | Engineering Capabilities |
| :--- | :--- | :--- | :--- |
| **01** | `01 // ORBITAL ACQUISITION` | **الرصد الفضائي المداري** | Real-time SGP4 propagation (`Sentinel-1A C-SAR`, `Sentinel-2A MSI`, `Landsat 9`, `ISS`, `NOAA-20`, `EgyptSat-A`, `Nilesat-301`), GLSL day/night terminator globe, Optical vs. off-nadir SAR swath simulation, Chase-Cam POV, Ground Station pass radar & one-click orbital dive. |
| **02** | `02 // MULTI-SENSOR RS & AI4EO` | **الاستشعار عن بُعد والذكاء الاصطناعي** | `1024×1024` multi-band satellite raster over the Giza/Nile corridor with real-time Split-Screen Swipe (`RGB`, `CIR`, `NDVI`, `NDWI`, `Thermal LST °C`, `SAR VV dB` w/ Lee speckle filter, `InSAR` subsidence fringes), 2.5D relief, AI4EO LULC segmentation stats & live 7-band Spectral Signature Plotter (`0.49–2.19 µm`). |
| **03** | `03 // AIRBORNE LiDAR LAB` | **المسح الليزري والسحابة النقطية** | GPU-accelerated **220,000+ point** WebGL soft-splat + Eye-Dome depth-shaded LiDAR cloud (`Ground`, `Vegetation`, `Buildings & Suspension Bridge`, `Water`, `Powerlines`), Bare-Earth DTM extraction, UAV `532nm` scanner animation & interactive 3D Cross-Section Slicer with live **2D Elevation Profile Graph**. |
| **04** | `04 // 3D DIGITAL TWIN & GIS` | **التوأم الرقمي المتكامل ونظم الـ GIS** | Sunlit LoD2 3D Urban & River-Valley Digital Twin with PBR architectural facades, animated Nile water ripples, riverbank trees, 7-layer 3D GIS Manager, Hydrological Flood Surge Simulator (`0–12m`), Solar Sun-Path Shadows (`05:30–18:30`), Point-to-Point 3D Laser Survey, 360° Viewshed Dome & dual **WGS-84 + UTM Zone 36N** attribute inspector. |

---

## Tech Stack
- **Core UI**: React 19, TypeScript, Tailwind CSS v4 (Daylight Architectural Studio & Night Observatory themes)
- **3D Graphics & Shaders**: Pure Three.js (`WebGLRenderer`, `PCFSoftShadowMap`, `OrbitControls`, custom GLSL shaders)
- **Orbital Mechanics**: `satellite.js` SGP4/SDP4 with live CelesTrak TLE fetch + onboard ephemeris fallback
- **Audio Engine**: Procedural Web Audio API harmonic marimba/sonar feedback

---

## Local Development & Build

```bash
# Install dependencies
npm install

# Run development server
npm run dev

# Typecheck & build static bundle for GitHub Pages (./dist)
npm run build
```

---

## Academic & Engineering Credits
## فريق العمل والإشراف الأكاديمي

- **Eng. Mohamed Abbas (م. محمد عباس)** — *Geomatics Systems & GeoAI Lead*
- **Eng. Ibrahim Youssef (م. إبراهيم يوسف)** — *3D Digital Twin & LiDAR Engineering*
- **Dr. Abeer Hegazy (د. عبير حجازي)** — *Academic Supervision & Remote Sensing Advisor*
