# GEONILE TWIN // Benha University × Wuhan University
### كلية بنها-ووهان للدراسات العليا (فرع العبور) — قسم الجيوماتكس (نظم المعلومات الجغرافية والاستشعار عن بُعد)

![React](https://img.shields.io/badge/React-19-2563EB?style=flat-square&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-0284C7?style=flat-square&logo=typescript)
![Three.js](https://img.shields.io/badge/Three.js-WebGL2-059669?style=flat-square&logo=threedotjs)
![MapLibre](https://img.shields.io/badge/MapLibre_GL-3D_Terrain-0D9488?style=flat-square)
![CRS](https://img.shields.io/badge/CRS-WGS--84%20%7C%20Dynamic%20UTM-475569?style=flat-square)

**GEONILE TWIN** is an interactive, real-time 5-stage Geomatics, Satellite Earth Observation, Airborne LiDAR, 3D Digital Twin, and Live Global WebGIS platform developed for **Benha-Wuhan College of Postgraduate Studies (BWCP) — Benha University (Obour Campus) × Wuhan University**.

Built with zero external API keys required — ready for live scientific demonstrations and GitHub Pages deployment.

---

## Connected 5-Stage Geomatics & GeoAI Pipeline
## مسار العمل الهندسي المتكامل (٥ مراحل متصلة)

| Stage | Workspace | Arabic Title | Engineering Capabilities |
| :--- | :--- | :--- | :--- |
| **01** | `01 // ORBITAL ACQUISITION` | **الرصد الفضائي المداري** | Real-time SGP4 propagation (`Sentinel-1A C-SAR`, `Sentinel-2A MSI`, `Landsat 9`, `ISS`, `NOAA-20`, `EgyptSat-A`, `Nilesat-301`), GLSL day/night terminator globe, dynamic AOI swath footprint (`2–200 km`), Chase-Cam POV & ground station pass radar. |
| **02** | `02 // MULTI-SENSOR RS & AI4EO` | **الاستشعار عن بُعد والذكاء الاصطناعي** | Real-world AWS Terrarium DEM + Esri Optical imagery fusion over any selected target (`2–200 km`) with Split-Screen Swipe (`RGB`, `CIR`, `NDVI`, `NDWI`, `Thermal LST °C`, `SAR VV dB` w/ Lee speckle filter, `InSAR` fringes), 2.5D relief, LULC stats & 7-band Spectral Signature Plotter. |
| **03** | `03 // AIRBORNE LiDAR LAB` | **المسح الليزري والسحابة النقطية** | GPU-accelerated **220,000+ point** WebGL soft-splat + Eye-Dome depth-shaded LiDAR cloud anchored to real site elevation (`Ground`, `Vegetation`, `Buildings & Bridge`, `Water`, `Powerlines`), Bare-Earth DTM extraction, UAV scanner & interactive 3D Cross-Section Slicer with live 2D Elevation Profile. |
| **04** | `04 // 3D DIGITAL TWIN & GIS` | **التوأم الرقمي المتكامل ونظم الـ GIS** | Sunlit LoD2 3D Urban & Terrain Digital Twin adapting dynamically to any chosen target & `km` extent, PBR facades, animated water ripples, 7-layer 3D GIS Manager, Flood Surge Simulator, Solar Sun-Path Shadows, 3D Laser Survey & 360° Viewshed Dome. |
| **05** | `05 // GLOBAL EO & GIS LAB` | **مختبر الرصد الفضائي العالمي والـ GIS** | Global MapLibre GL 3D DEM Terrain engine (`AWS Terrarium`), Esri/Sentinel-2 basemaps, NASA GIBS daily satellite layers (`VIIRS`, `MODIS 7-2-1`, `MODIS LST`), Google Earth Engine (GEE) XYZ connector, strategic `flyTo` bookmarks & live Open-Meteo / Elevation / Nominatim telemetry. |

---

## Tech Stack
- **Core UI**: React 19, TypeScript, Tailwind CSS v4 (Daylight Architectural Studio & Night Observatory themes)
- **3D & WebGIS Engines**: Pure Three.js (`WebGLRenderer`, `PCFSoftShadowMap`, `OrbitControls`, custom GLSL) + MapLibre GL JS (3D Terrain DEM)
- **Orbital Mechanics**: `satellite.js` SGP4/SDP4 with live CelesTrak TLE fetch + onboard ephemeris fallback
- **Open Geo/EO APIs**: AWS Terrarium DEM, Esri World Imagery, Sentinel-2 Cloudless, NASA GIBS WMTS, Open-Meteo Forecast & Elevation, Photon Komoot & Nominatim OSM

---

## Local Development & Build

```bash
npm install
npm run dev
npm run build
```

---

## Institutional Attribution
**Benha-Wuhan College of Postgraduate Studies (BWCP) — Obour Campus**  
**Geomatics Department (GIS & Remote Sensing)**  
**Benha University × Wuhan University**
