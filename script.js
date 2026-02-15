// Initialize Leaflet map
const map = L.map('map').setView([35.5, -79], 7);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18
}).addTo(map);

let geoLayer;
let geoData = null;
let cachedData = {}; // Cache for on-demand variables
let countyLayersByFips = {};
let countyLayersByName = {};

const colorSchemes = {
    Blues: ['#eff3ff','#bdd7e7','#6baed6','#3182bd','#08519c'],
    Reds: ['#fee5d9','#fcae91','#fb6a4a','#de2d26','#a50f15'],
    Greens: ['#edf8e9','#bae4b3','#74c476','#31a354','#006d2c'],
    Purples: ['#f2f0f7','#cbc9e2','#9e9ac8','#756bb1','#54278f']
};

const censusVars = {
    "P1_001N": "Population (Total)",
    "B19013_001E": "Median Household Income",
    "P2_002N": "White Population",
    "P2_003N": "Black Population",
    "P2_005N": "Asian Population",
    "P12_001N": "Age (Total)"
};

// Load NC county GeoJSON
async function loadGeoJSON() {
    const url = "https://raw.githubusercontent.com/plotly/datasets/master/geojson-counties-fips.json";
    const response = await fetch(url);
    const geo = await response.json();
    geo.features = geo.features.filter(f => f.id.startsWith("37"));
    return geo;
}

// Fetch Decennial variable on demand
async function fetchDecennial(variable) {
    const url = `https://api.census.gov/data/2020/dec/pl?get=${variable}&for=county:*&in=state:37`;
    const response = await fetch(url);
    const data = await response.json();

    const dict = {};
    data.slice(1).forEach(row => {
        const val = Number(row[0]);
        const county = row[2];
        const fips = "37" + county.padStart(3, '0');
        dict[fips] = val;
    });

    return dict;
}

// Fetch ACS variable on demand
async function fetchACS(variable) {
    const url = `https://api.census.gov/data/2020/acs/acs5?get=${variable}&for=county:*&in=state:37`;
    const response = await fetch(url);
    const data = await response.json();

    const dict = {};
    data.slice(1).forEach(row => {
        const val = Number(row[0]);
        const county = row[1];
        const fips = "37" + county.padStart(3, '0');
        dict[fips] = val;
    });

    return dict;
}

// Load variable on demand
async function loadVariable(variable) {
    if (cachedData[variable]) return cachedData[variable];

    const isACS = variable.startsWith("B");
    const dict = isACS ? await fetchACS(variable) : await fetchDecennial(variable);

    cachedData[variable] = dict;
    return dict;
}

function getColor(value, scheme) {
    const ramp = colorSchemes[scheme];
    if (value > 200000) return ramp[4];
    if (value > 100000) return ramp[3];
    if (value > 50000)  return ramp[2];
    if (value > 25000)  return ramp[1];
    return ramp[0];
}

function updateLegend(scheme) {
    const ramp = colorSchemes[scheme];
    const legend = document.getElementById("legend");

    legend.innerHTML = "<b>Legend</b><br>";

    const labels = [
        "> 200,000",
        "100,000 – 200,000",
        "50,000 – 100,000",
        "25,000 – 50,000",
        "< 25,000"
    ];

    ramp.forEach((color, i) => {
        legend.innerHTML += `
            <div class="legend-item">
                <div class="legend-color" style="background:${color}"></div>
                ${labels[i]}
            </div>
        `;
    });
}

function updateCharts(name, fips) {
    const charts = document.getElementById("charts");

    const pop = cachedData["P1_001N"]?.[fips] ?? 0;
    const white = cachedData["P2_002N"]?.[fips] ?? 0;
    const black = cachedData["P2_003N"]?.[fips] ?? 0;
    const asian = cachedData["P2_005N"]?.[fips] ?? 0;

    if (!pop) {
        charts.innerHTML = "No data available.";
        return;
    }

    const whitePct = (white / pop) * 100;
    const blackPct = (black / pop) * 100;
    const asianPct = (asian / pop) * 100;
    const otherPct = Math.max(0, 100 - whitePct - blackPct - asianPct);

    charts.innerHTML = `
        <b>${name} County</b><br><br>
        <div class="chart-row">
            <div class="chart-label">White (${whitePct.toFixed(1)}%)</div>
            <div class="chart-bar-container">
                <div class="chart-bar" style="width:${whitePct}%; background:#4c78a8;"></div>
            </div>
        </div>
        <div class="chart-row">
            <div class="chart-label">Black (${blackPct.toFixed(1)}%)</div>
            <div class="chart-bar-container">
                <div class="chart-bar" style="width:${blackPct}%; background:#f58518;"></div>
            </div>
        </div>
        <div class="chart-row">
            <div class="chart-label">Asian (${asianPct.toFixed(1)}%)</div>
            <div class="chart-bar-container">
                <div class="chart-bar" style="width:${asianPct}%; background:#54a24b;"></div>
            </div>
        </div>
        <div class="chart-row">
            <div class="chart-label">Other (${otherPct.toFixed(1)}%)</div>
            <div class="chart-bar-container">
                <div class="chart-bar" style="width:${otherPct}%; background:#e45756;"></div>
            </div>
        </div>
    `;
}

function drawMap(geo, dataDict, variable, scheme) {
    if (geoLayer) map.removeLayer(geoLayer);
    countyLayersByFips = {};
    countyLayersByName = {};

    geoLayer = L.geoJSON(geo, {
        style: feature => {
            const fips = feature.id;
            const val = dataDict[fips] ?? 0;

            return {
                fillColor: getColor(val, scheme),
                weight: 1,
                color: "#333",
                fillOpacity: 0.8
            };
        },
        onEachFeature: (feature, layer) => {
            const fips = feature.id;
            const val = dataDict[fips] ?? 0;
            const name = feature.properties.NAME;

            layer.bindPopup(
                `<b>${name} County</b><br>FIPS: ${fips}<br>${censusVars[variable]}: ${val.toLocaleString()}`
            );

            layer.on("mouseover", function () {
                this.setStyle({ weight: 3, color: "#000" });
            });

            layer.on("mouseout", function () {
                this.setStyle({ weight: 1, color: "#333" });
            });

            layer.on("click", function () {
                updateCharts(name, fips);
            });

            countyLayersByFips[fips] = layer;
            countyLayersByName[name.toLowerCase()] = layer;
        }
    }).addTo(map);
}

function setupSearch() {
    const input = document.getElementById("countySearch");
    const btn = document.getElementById("searchBtn");

    btn.addEventListener("click", () => {
        const query = input.value.trim().toLowerCase();
        if (!query) return;

        const layer = countyLayersByName[query];
        if (layer) {
            map.fitBounds(layer.getBounds());
            layer.openPopup();
            const fips = layer.feature.id;
            const name = layer.feature.properties.NAME;
            updateCharts(name, fips);
        } else {
            alert("County not found. Try exact county name (e.g. Wake).");
        }
    });
}

function setupDownloadCsv() {
    const btn = document.getElementById("downloadCsv");
    btn.addEventListener("click", () => {
        const variable = document.getElementById("dataVar").value;
        const varLabel = censusVars[variable];
        const dataDict = cachedData[variable];

        let csv = "county,fips,variable,value\n";

        geoData.features.forEach(f => {
            const fips = f.id;
            const name = f.properties.NAME;
            const val = dataDict[fips] ?? 0;
            csv += `"${name}",${fips},"${varLabel}",${val}\n`;
        });

        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "nc_counties_data.csv";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    });
}

function setupYearSlider() {
    const slider = document.getElementById("yearSlider");
    const label = document.getElementById("yearLabel");
    slider.addEventListener("input", () => {
        label.textContent = slider.value;
    });
}

(async function init() {
    geoData = await loadGeoJSON();

    // Preload race variables for sidebar charts
    await loadVariable("P1_001N");
    await loadVariable("P2_002N");
    await loadVariable("P2_003N");
    await loadVariable("P2_005N");

    const dataVarSelect = document.getElementById("dataVar");
    const colorSchemeSelect = document.getElementById("colorScheme");

    async function updateMap() {
        const variable = dataVarSelect.value;
        const scheme = colorSchemeSelect.value;

        const dataDict = await loadVariable(variable);
        drawMap(geoData, dataDict, variable, scheme);
        updateLegend(scheme);
    }

    dataVarSelect.addEventListener("change", updateMap);
    colorSchemeSelect.addEventListener("change", updateMap);

    setupSearch();
    setupDownloadCsv();
    setupYearSlider();

    updateMap();
})();
