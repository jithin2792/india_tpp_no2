# GHG Emission Monitoring — Indian coal power plants (NO₂ / NOₓ)

Daily NOₓ emission estimates for the large coal power plants of India (100 sites,
all plants ≥ 1000 MW), from NO₂ plumes seen by TROPOMI on Sentinel-5P, using the
cross-sectional flux method. CO₂ (CO2M) will be added after that mission's launch.

By GMA Lab — https://home.iiserb.ac.in/~dhanya/

The results are computed on the lab's workstation and this repository is updated
automatically after each daily run. Open the website for maps, plume figures, time
series and the method notes. The tables are plain text:

- `emissions.txt`: one row per observed overpass (best available version)
- `emissions_summary.txt`: per-plant statistics of all estimates so far

Method adapted from: Sukumaran, J., Pillai, D., Kuhlmann, G., Thilakan, V., and Dhiman, A.:
Monitoring Indian CO2 emissions: An integrated satellite-based dual-species approach using
TROPOMI and CO2M retrievals, Atmos. Meas. Tech., 19, 8229–8251,
https://doi.org/10.5194/amt-19-8229-2026, 2026.

Estimates are first made with near-real-time data and GFS wind and are improved
later (ERA5 wind, then the offline TROPOMI product), so recent values can change.

Data: Copernicus Sentinel-5P TROPOMI (via NASA GES DISC), ERA5 (Copernicus Climate
Change Service), GFS (via Open-Meteo), OpenStreetMap, Natural Earth.
