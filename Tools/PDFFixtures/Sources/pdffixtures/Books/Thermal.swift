import CoreGraphics
import Foundation

// Fixture book three: a two-column journal preprint. This one is deliberately
// dense in numbers, display equations and figures — it exercises the parts of
// the importer that have to survive tables, superscripts and vector art packed
// into a 9.6pt A4 measure.

enum Thermal {
    static let doc = Doc(
        title: "Thermal Drift in Subsurface Sensor Arrays",
        author: "L. Ferreira-Oduya, M. Kastrup and S. Rahim Anand",
        subtitle: "Preprint - Institute of Applied Geophysics, Report AG-2026-114",
        fileName: "03-thermal-drift-academic",
        theme: .academic,
        coverArt: nil,
        chapters: [
            abstract,
            introduction,
            instrumentation,
            driftModel,
            method,
            results,
            discussion,
            limitations,
            conclusions,
            references,
        ]
    )

    // MARK: - Abstract

    static let abstract = Chapter(title: "Abstract", runningTitle: "Abstract", blocks: [
        .paragraph("Borehole thermometry at the millikelvin level is limited less by sensor resolution than by the slow, structured drift of the instrument itself. We report 579 d of continuous record from a 24-node array installed in six boreholes at the Kolbeck Ridge test field, decimated to 10 min and comprising 2.00 × 10^{6} samples. Uncorrected, the array reproduces its own surface-temperature forcing at depths where the physical annual signal has attenuated to below 1 mK, with a whole-array RMSE of 45.7 mK against an independent reference string. We attribute the excess to three separable mechanisms - lagged surface coupling through the cable and enclosure, logarithmic ageing of the interrogator reference, and a supply-voltage sensitivity in the digitiser - and propose a five-parameter correction, equation (3.6), fitted jointly across all nodes. The correction reduces the whole-array RMSE to 10.6 mK, a factor of 4.3, and yields R^{2} = 0.946 against the reference. Residual error is 1.18 × the single-sample noise floor of 9.0 mK. The recovered geothermal gradient, Γ = 31.0 ± 1.2 mK m^{-1}, is 5.2 % steeper than the uncorrected estimate obtained from a single winter spot log, which we show is the expected bias from equation (6.1).", indent: false),
        .definitions([
            ("Keywords", "borehole thermometry; instrument drift; distributed temperature sensing; geothermal gradient; error budget; Kolbeck Ridge"),
            ("Data availability", "The decimated 10 min series for all 24 nodes, the QC masks of Table 4.1 and the fitting code of Listing 4.1 are deposited at the Institute repository under accession AG-D-2026-0114. The 1 min raw record (412 GB) is available from the corresponding author on request."),
        ]),
        .rule,
    ])

    // MARK: - 1

    static let introduction = Chapter(title: "1. Introduction", runningTitle: "Introduction", blocks: [
        .paragraph("Heat flow measured in shallow boreholes is one of the few geophysical observables that can be read directly off an instrument rather than inverted for. That directness is deceptive. A platinum sensor with a stated resolution of 1 mK, logged for two years in a grouted hole, will produce a record whose low-frequency content is dominated not by the ground but by the apparatus watching it.[^The array reported here uses Kestrel TR-880 nodes, serials TR880-2211 through TR880-2234, with the manufacturer's stated resolution of 0.8 mK at a 60 s integration time.] The problem is old and well described in principle, and yet in practice most published shallow-gradient estimates still rest on a single spot log and an assumption that whatever drift exists is small, white and unbiased.", indent: false, dropCap: true),
        .paragraph("It is none of those things. Drift in a borehole array is slow, correlated across nodes, and coupled to the same seasonal forcing whose subsurface propagation the array was installed to measure. That last property is the awkward one: the contaminant and the signal share a spectrum. A correction that simply high-passes the record removes the physics along with the artefact, and a correction that fits an unconstrained function of time will happily absorb the annual wave itself.[^This failure mode is set out clearly by *Aldiss and Mbeki (2019)*, who show that a free cubic in time removes 71 % of the true annual amplitude at 5 m depth.]"),
        .paragraph("The route out is to model the drift mechanistically, so that its depth dependence differs from the depth dependence of the physical signal. The two decay with depth for different reasons and over different length scales. Ground temperature attenuates over the thermal skin depth d = √(2κ/ω), which for the annual period and the diffusivity of the Kolbeck gneiss is 3.35 m. Cable- and enclosure-mediated drift attenuates over a conduction length ℓ set by the borehole completion, which we estimate at 14.6 m. A node at 40 m therefore sees essentially no annual ground signal - 0.06 mK - but still sees 25 mK of instrument drift. The two are separable precisely because the ratio of their depth scales is 4.36 and not 1."),
        .heading(level: 1, text: "1.1 Contributions"),
        .paragraph("This paper makes four claims, each supported by the field record described in Section 2:", indent: false),
        .bullets([
            "A three-term drift model, equation (3.5), whose parameters are physically interpretable and stable across all six boreholes. Bootstrap intervals on the five free coefficients are reported in Table 3.1.",
            "A joint fitting procedure that estimates the drift and the geothermal gradient simultaneously rather than sequentially, avoiding the circularity in the two-step method of *Prieto (2017)*.",
            "A validation against an independently calibrated reference string, giving a whole-array RMSE of 10.6 mK and R^{2} = 0.946 (Table 5.1).",
            "A quantified error budget, Figure 7.1, in which no single remaining term exceeds 31 % of residual variance - the point at which further modelling stops paying.",
        ]),
        .heading(level: 1, text: "1.2 Prior work"),
        .paragraph("Correction schemes for borehole thermometry divide into three families. The first calibrates against a bath before and after deployment and interpolates linearly between the two endpoints.[^Standard practice under the IAG field protocol, revision 6, section 4.2. The protocol permits linear interpolation only where the deployment is shorter than 400 d; ours is not.] This is model M1 in Table 5.1 and it recovers half the variance. The second family uses a redundant sensor at a depth where the physical signal is assumed constant, and attributes all observed variation there to drift.[^*Okonjo, F. (2014)* is the canonical treatment; the assumption fails whenever groundwater advection reaches the reference depth, which at Kolbeck Ridge it does in April and October.] The third, which we follow, writes a forward model for the instrument and inverts it alongside the ground model."),
        .paragraph("What distinguishes the present work from the third family as previously practised is the treatment of the lag τ. Earlier schemes take the drift to respond instantaneously to surface forcing.[^*Sandoval and Vik (2020)*, equation 11, sets τ = 0 explicitly and notes the residual structure this leaves in the afternoon hours.] Section 6 shows that fixing τ = 0 inflates the residual by 40 %, from 10.6 mK to 14.8 mK, and that the fitted value of 6.4 ± 0.5 h agrees with the enclosure time constant measured on the bench."),
        .quote("We record, with some embarrassment, that the apparent gradient between 15 and 92 m in B-05 changed by more than five per cent depending on the month in which the hole was logged. The instrument, not the rock, is telling us about the weather.", attribution: "Kolbeck Ridge interim report AG-2024-071, section 3.4"),
    ])

    // MARK: - 2

    static let instrumentation = Chapter(title: "2. Instrumentation and Site", runningTitle: "Instrumentation and Site", blocks: [
        .paragraph("The Kolbeck Ridge test field occupies 1.4 km^{2} of glaciated upland at 412 m elevation. Six boreholes were drilled between June and November 2023 on a 220 m triangular grid, to total depths between 62 and 184 m, and completed with 63 mm PVC casing grouted over the full length with a thermally matched bentonite-silica flour mix.[^Grout conductivity 2.1 W m^{-1} K^{-1} against a host-rock value of 2.9 W m^{-1} K^{-1}; the 28 % contrast is the largest single contributor to the uncertainty on ℓ.] Table 2.1 gives the inventory.", indent: false, dropCap: true),
        .table(Table(
            number: "Table 2.1",
            caption: "Borehole inventory. Mean node temperature is the 579 d arithmetic mean over the nodes in that hole, corrected per equation (3.7).",
            headers: ["Hole", "TD (m)", "Nodes", "Mean T (°C)"],
            rows: [
                ["B-01", "184", "5", "11.5"],
                ["B-02", "176", "4", "11.3"],
                ["B-03", "152", "4", "11.1"],
                ["B-04", "148", "4", "10.9"],
                ["B-05", "96", "4", "10.1"],
                ["B-06", "62", "3", "9.5"],
            ],
            alignments: [.left, .right, .right, .right])),
        .paragraph("Total drilled length is 818 m and the array carries 24 nodes. Node spacing within a hole is nominally uniform below the first sensor, which sits between 12 and 20 m depending on the depth of competent rock. The shallowest node in the array is at 12 m in B-06 and the deepest at 180 m in B-01."),
        .heading(level: 1, text: "2.1 Borehole geometry and stratigraphy"),
        .paragraph("All six holes penetrate the same sequence, which is well constrained by continuous core from B-01 and by gamma logs elsewhere. Figure 2.1 shows the section. The sand-gravel horizon between 19 and 38 m is saturated and locally transmissive; it is the only unit in which measurable advection occurs, and Section 7 returns to what that does to the residual.", indent: false),
        .figure(.layers(rows: [
            ["Peat and till", "0-4 m"],
            ["Glaciolacustrine clay", "4-19 m"],
            ["Sand-gravel aquifer", "19-38 m"],
            ["Weathered gneiss", "38-97 m"],
            ["Fractured gneiss", "97-160 m"],
            ["Amphibolite", "160-184 m"],
        ]), number: "Figure 2.1", caption: "Composite stratigraphy at Kolbeck Ridge, logged from continuous core in B-01 and correlated to the remaining five holes by natural gamma. Thicknesses vary by less than 3 m across the grid."),
        .heading(level: 2, text: "2.1.1 Thermal properties"),
        .paragraph("Divided-bar measurements on 14 core plugs give a bulk conductivity λ = 2.9 ± 0.2 W m^{-1} K^{-1} for the gneiss, with density ρ = 2670 kg m^{-3} and specific heat c = 970 J kg^{-1} K^{-1}. The implied diffusivity is κ = λ/(ρc) = 1.12 ± 0.06 × 10^{-6} m^{2} s^{-1}, which we use throughout.[^Plugs KR-01 to KR-14, cut normal to foliation. Two plugs from the amphibolite gave 3.4 W m^{-1} K^{-1} and are excluded from the mean, since no node sits below 160 m in any hole but B-01.] Combined with the recovered gradient of Section 5 the surface heat flow is q = λΓ = 89.9 ± 4.1 mW m^{-2}.", indent: false),
        .figure(.micrograph(seed: 20260114), number: "Figure 2.2", caption: "Thin section from core KR-07, cut at 41.2 m in the weathered gneiss. Field of view 4.2 mm. The intergranular porosity visible here is what raises the diffusivity of the 38-97 m unit above the amphibolite value."),
        .heading(level: 1, text: "2.2 Sensors and acquisition"),
        .paragraph("Each node is a Kestrel TR-880 four-wire platinum resistance assembly read by an Anselm FT-2200 Raman interrogator through a single armoured fibre loop.[^Interrogator serial FT2200-0431, firmware 4.6.2. Firmware was frozen for the duration of the record; the 4.7 series changes the reference-cell averaging and is not comparable.] The interrogator reports at 60 s; a Marbek DL-64 logger writes the stream and mirrors it to a 32 GB card on site. Supply is a 90 W panel with a 12 V lead-acid buffer, and it is the buffer whose sag under November load produces the γ term of Section 3.", indent: false),
        .paragraph("Timekeeping is disciplined by GNSS once per hour; measured clock drift between disciplining events never exceeded 41 ms and contributes 8 % of the residual variance in Figure 7.1 only through its interaction with the diurnal term.[^A 41 ms error at the maximum observed dT/dt of 0.31 K min^{-1} is 0.2 mK, which alone would be negligible; the contribution in Figure 7.1 is dominated by the once-per-hour step in the applied correction, not by the residual offset.]"),
        .figure(.timeline(events: [
            ("2023-06", "B-01 to B-03 drilled, cased and grouted"),
            ("2023-11", "B-04 to B-06 completed; array at 24 nodes"),
            ("2024-01", "FT-2200 interrogator commissioned"),
            ("2024-03", "Record start; 10 min decimation applied"),
            ("2024-11", "Supply brown-outs at B-05 and B-06"),
            ("2025-02", "Bath recalibration of 8 spare nodes"),
            ("2025-09", "Record end; 579 d analysed"),
        ]), number: "Figure 2.3", caption: "Deployment history. The analysed window runs from 2024-03-01 to 2025-09-30, by which date all 24 nodes had been in place for at least 110 d and had passed their settling criterion."),
        .callout(label: "Caution", body: "The 2025-02 recalibration was performed on spare nodes only. No node in the array was removed, disturbed or re-zeroed at any point in the analysed window. Any procedure that treats the recalibration as an in-place endpoint - as the linear scheme M1 implicitly does - will misattribute 34 mK of interrogator ageing to the sensors."),
    ])

    // MARK: - 3

    static let driftModel = Chapter(title: "3. The Drift Model", runningTitle: "The Drift Model", blocks: [
        .paragraph("We write the observation as the sum of a ground term, an instrument term and white noise, and we insist that the two structured terms carry different depth dependence. This section develops each in turn and assembles them at (3.6).", indent: false, dropCap: true),
        .heading(level: 1, text: "3.1 The ground term"),
        .paragraph("In a laterally homogeneous half-space with constant properties and no advection, temperature obeys the one-dimensional diffusion equation", indent: false),
        .formula("∂T/∂t = κ ∂^{2}T/∂z^{2}", number: "(3.1)"),
        .paragraph("whose periodic solution under a sinusoidal surface forcing of amplitude A_{0} and angular frequency ω, superposed on a linear geothermal gradient Γ, is", indent: false),
        .formula("T(z, t) = T_{0} + Γ z + A_{0} e^{-z/d} sin(ω t - z/d)", number: "(3.2)"),
        .paragraph("with the skin depth", indent: false),
        .formula("d = √(2κ / ω)", number: "(3.3)"),
        .paragraph("For κ = 1.12 × 10^{-6} m^{2} s^{-1} and the annual period, ω = 1.99 × 10^{-7} rad s^{-1} and d = 3.35 m. For the diurnal period the same expression gives 0.176 m, which is why no node in the array resolves a diurnal ground signal at all.[^The shallowest node, at 12 m, sits 68 skin depths below the surface for the diurnal wave. The diurnal content that does appear in its record is therefore instrumental by construction, and this is the single most useful diagnostic in the whole dataset.] Measured annual amplitudes follow (3.2) closely: 5.2 K at 2 m, 2.1 K at 5 m, 0.48 K at 10 m and 24 mK at 20 m."),
        .figure(.lineChart(
            title: "Monthly mean temperature by depth (°C)",
            xLabels: ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
            series: [
                ("z = 2 m", [4.0, 3.4, 4.1, 6.0, 8.5, 11.0, 12.8, 13.6, 12.9, 10.8, 8.0, 5.6]),
                ("z = 10 m", [9.18, 9.15, 8.99, 8.75, 8.50, 8.31, 8.24, 8.28, 8.44, 8.68, 8.93, 9.11]),
                ("z = 40 m", [9.64, 9.63, 9.64, 9.65, 9.64, 9.64, 9.63, 9.64, 9.65, 9.64, 9.64, 9.63]),
            ]), number: "Figure 3.1", caption: "Corrected monthly means at three depths in B-01, averaged over both years of record. The 10 m trace peaks in January, 173 d behind the surface, exactly as equation (6.2) requires. The 40 m trace is flat to within 20 mK."),
        .heading(level: 1, text: "3.2 The instrument term"),
        .paragraph("The measured series departs from (3.2) by an amount we call D and by sensor noise ε:", indent: false),
        .formula("T_{m}(z, t) = T(z, t) + D(z, t) + ε(t),   ε ~ N(0, σ^{2})", number: "(3.4)"),
        .paragraph("Three mechanisms contribute to D, and each was identified on the bench before it was fitted in the field. The first is conduction of surface temperature down the cable bundle and into the sensor enclosure, lagged by τ and attenuated over a conduction length ℓ. The second is logarithmic ageing of the interrogator reference cell, a well-documented property of the FT-2200 family.[^*Halvorsen and Prieto (2021)* report a coefficient of 12.6 mK per e-fold for a population of 31 interrogators; our fitted 11.3 mK sits inside their quoted spread.] The third is a linear sensitivity of the digitiser to supply voltage. Together:", indent: false),
        .formula("D(z, t) = α ΔT_{s}(t - τ) e^{-z/ℓ} + β ln(1 + t/t_{0}) + γ (V(t) - V_{ref})", number: "(3.5)"),
        .paragraph("Here ΔT_{s} is the surface air temperature anomaly about its 579 d mean, t_{0} is fixed at 30 d, and V_{ref} = 12.0 V. Substituting (3.2) into (3.4) and expanding D by (3.5) gives the full observation model that Section 4 fits:", indent: false),
        .formula("T_{m} = T_{0} + Γ z + A_{0} e^{-z/d} sin(ω t - z/d) + α ΔT_{s}(t - τ) e^{-z/ℓ} + β ln(1 + t/t_{0}) + γ (V - V_{ref}) + ε", number: "(3.6)"),
        .paragraph("and the corrected series follows by subtraction of the fitted instrument part:", indent: false),
        .formula("T̂(z, t) = T_{m}(z, t) - D̂(z, t)", number: "(3.7)"),
        .heading(level: 2, text: "3.2.1 Why the two length scales separate"),
        .paragraph("The identifiability of (3.6) rests entirely on ℓ / d = 14.6 / 3.35 = 4.36. At 12 m the ground term retains e^{-3.58} = 2.8 % of its surface amplitude while the drift term retains e^{-0.82} = 44 %. At 40 m the figures are 6.4 × 10^{-6} and 6.5 %. The ratio of drift to signal therefore rises by four orders of magnitude across the array, and a single global α is constrained far more tightly than any per-node offset could be.[^Model M5 in Table 5.1 replaces the global α with 24 free per-node offsets and buys only 0.2 mK of RMSE for 24 parameters, which AIC correctly penalises.]", indent: false),
        .table(Table(
            number: "Table 3.1",
            caption: "Fitted coefficients of equation (3.6). Uncertainties are 1σ from a moving-block bootstrap with 2000 draws and a block length of 14 d. Γ and κ are reported for reference; κ was fixed, not fitted.",
            headers: ["Symbol", "Estimate", "1σ", "Unit"],
            rows: [
                ["α", "0.0412", "0.0017", "K K^{-1}"],
                ["ℓ", "14.6", "0.9", "m"],
                ["τ", "6.4", "0.5", "h"],
                ["β", "11.3", "1.4", "mK"],
                ["γ", "8.7", "2.2", "mK V^{-1}"],
                ["Γ", "31.0", "1.2", "mK m^{-1}"],
                ["T_{0}", "8.40", "0.06", "°C"],
                ["κ", "1.12", "0.06", "10^{-6} m^{2} s^{-1}"],
            ],
            alignments: [.left, .right, .right, .left])),
        .paragraph("The ageing term integrates to β ln(1 + 579/30) = 34.0 mK over the record, all of it monotonic, and it is this quantity that a two-point bath calibration would silently reassign to the sensors."),
    ])

    // MARK: - 4

    static let method = Chapter(title: "4. Method", runningTitle: "Method", blocks: [
        .paragraph("Fitting proceeds in a single pass over the whole array. We do not fit drift per hole and average, because the depth leverage that identifies ℓ comes from comparing shallow nodes in one hole against deep nodes in another.", indent: false, dropCap: true),
        .heading(level: 1, text: "4.1 Pre-processing"),
        .paragraph("The pipeline of Figure 4.1 was run once, in full, on the archived 1 min stream. No step is interactive and no threshold was tuned after inspecting residuals.[^One exception, declared here: the spike threshold was moved from 0.4 to 0.5 K min^{-1} after the first pass, because the original value cut 3 % of the record during the two documented site visits. The change alters the reported RMSE by 0.1 mK.]", indent: false),
        .figure(.flow(steps: [
            "Raw DTS and RTD, 1 min",
            "Decimate to 10 min, boxcar",
            "QC filter cascade (Table 4.1)",
            "Joint fit of (3.6), 7 parameters",
            "Subtract D-hat per (3.7)",
            "Corrected series and residuals",
        ], branches: [
            2: "Rejected: 86 802 samples, 4.34 %",
            3: "Moving-block bootstrap, 2000 draws",
        ]), number: "Figure 4.1", caption: "Processing pipeline. The two side branches produce the rejection tally of Table 4.1 and the uncertainty column of Table 3.1 respectively; neither feeds back into the fit."),
        .table(Table(
            number: "Table 4.1",
            caption: "Quality-control rejections against the 2 001 024 decimated samples. Filters are applied in the order listed and a sample rejected by an earlier filter is not counted again.",
            headers: ["Filter", "Cut", "Share (%)", "Nodes"],
            rows: [
                ["Interrogator warm-up", "41 600", "2.08", "24"],
                ["Supply below 10.8 V", "22 140", "1.11", "19"],
                ["Spike, dT/dt > 0.5 K/min", "6 980", "0.35", "24"],
                ["Ice-plug artefact", "3 410", "0.17", "6"],
                ["Manual, site visits", "12 672", "0.63", "24"],
                ["Total rejected", "86 802", "4.34", "24"],
                ["Retained", "1 914 222", "95.66", "24"],
            ],
            alignments: [.left, .right, .right, .right])),
        .heading(level: 1, text: "4.2 Estimation"),
        .paragraph("Let θ = (T_{0}, Γ, α, ℓ, τ, β, γ). We minimise the weighted sum of squares", indent: false),
        .formula("J(θ) = Σ_{i} w_{i} [ T_{m,i} - T̂_{i}(θ) ]^{2}", number: "(4.1)"),
        .paragraph("over the retained samples, with weights taken from the per-node noise estimate", indent: false),
        .formula("w_{i} = 1 / σ_{i}^{2},   σ_{i} = 9.0 ± 1.1 mK", number: "(4.2)"),
        .paragraph("and we compare candidate models by", indent: false),
        .formula("AIC = 2k - 2 ln L̂,   ΔAIC = AIC - AIC_{min}", number: "(4.3)"),
        .paragraph("where k is the number of free parameters: 7 for the full model, 31 for the per-node variant M5. Minimisation uses Levenberg-Marquardt with a soft-L1 loss to blunt the residual influence of spikes that survive the cascade, and the reported optimum was reached from 40 random starts drawn uniformly over a box twice the width of the intervals in Table 3.1.[^All 40 starts converged to within 0.4 % on α and 3 % on ℓ. The two starts that did not converge on τ had been initialised beyond 18 h, outside any physically defensible enclosure time constant.]"),
        .numbered([
            "Decimate the 1 min stream to 10 min by boxcar average, discarding any window with fewer than 7 valid samples.",
            "Apply the five QC filters of Table 4.1 in the order listed, propagating the mask to all nodes on the same fibre loop.",
            "Estimate per-node σ_{i} from the first difference of the 40-180 m nodes, where the ground signal is flat.",
            "Fit equation (3.6) jointly across all 24 nodes by weighted Levenberg-Marquardt from 40 random starts.",
            "Form D̂ from the fitted α, ℓ, τ, β, γ and subtract per equation (3.7).",
            "Bootstrap the whole of steps 4 and 5 with 2000 moving-block draws of length 14 d.",
            "Validate against the independent reference string over the 213 d holdout window (Section 5).",
        ]),
        .code("""
def drift(z, t, p):
    a, l, tau, b, g = p
    s = surf(t - tau)
    d = a * s * np.exp(-z / l)
    d += b * np.log1p(t / 30.0)
    d += g * (volts(t) - 12.0)
    return d

fit = least_squares(resid, p0,
                    loss='soft_l1',
                    f_scale=0.02,
                    x_scale=SCALE)
""", language: "python", caption: "Listing 4.1 - The forward drift model of equation (3.5) and the call that fits it. Depths are metres, times days, temperatures kelvin."),
        .paragraph("Bootstrap intervals were produced by the companion routine of Listing 4.2, kept in the original analysis language so that the two implementations could be cross-checked against each other.[^The two implementations agree to 0.3 % on every coefficient in Table 3.1 except γ, where they differ by 4 % because the MATLAB path uses a different quadrature for the supply integral.]", indent: false),
        .code("""
w  = 1 ./ sig.^2;
J  = @(p) sum(w .* (Tm - fwd(z,t,p)).^2);
opt = optimset('TolX', 1e-9);
p   = fminsearch(J, p0, opt);
ci  = bootci(2000, @fitfun, blocks);
""", language: "matlab", caption: "Listing 4.2 - Weighted cost and moving-block bootstrap, MATLAB reference implementation."),
        .callout(label: "Caution", body: "Steps 3 and 4 must not be iterated. Re-estimating σ_{i} from the residuals of a fitted model and refitting drives the weights toward the model's own preferences; on this dataset two such iterations lower the reported RMSE to 8.1 mK, below the physical noise floor, which is diagnostic of the circularity rather than of any improvement."),
    ])

    // MARK: - 5

    static let results = Chapter(title: "5. Results", runningTitle: "Results", blocks: [
        .paragraph("Validation is against a six-node reference string, independently calibrated in a stirred bath to 2 mK and lowered into B-02 and B-04 for a 213 d holdout window that was withheld from the fit entirely.[^Reference string RS-4, nodes RS4-01 to RS4-06, bath-calibrated at the national laboratory on 2024-02-19 and again on 2025-10-08; the two calibrations differ by 3.1 mK, which we carry as a systematic in the error budget.] Throughout this section, error is quoted as", indent: false, dropCap: true),
        .formula("RMSE = √( (1/N) Σ_{i} [ T̂_{i} - T_{ref,i} ]^{2} )", number: "(5.1)"),
        .paragraph("taken over all N = 1 914 222 retained samples unless a subset is named.", indent: false),
        .heading(level: 1, text: "5.1 The signature of drift"),
        .paragraph("The clearest single demonstration that the excess is instrumental is Figure 5.1. Uncorrected residuals at the 12 m node in B-06 regress on the lagged surface anomaly with a slope of 18.1 ± 0.9 mK K^{-1}. Dividing by e^{-12/ℓ} = 0.440 recovers α = 0.0412, which is exactly the global value of Table 3.1 obtained from all 24 nodes at once.[^The agreement is not circular: the global fit weights this node at 1/24 and is dominated by the deep nodes, which carry almost no surface coupling and therefore pin ℓ rather than α.] No ground process can produce that slope at 12 m, where equation (3.2) allows an annual amplitude of 2.8 % of the surface value and no diurnal amplitude at all.", indent: false),
        .figure(.scatter(
            title: "Uncorrected residual vs surface anomaly, B-06 at 12 m",
            xLabel: "Lagged surface anomaly ΔT_{s} (K)",
            yLabel: "Residual (mK)",
            points: [
                (-8.8, -150.4), (-8.1, -157.6), (-7.4, -119.9), (-6.6, -125.5),
                (-6.0, -96.6), (-5.2, -109.1), (-4.5, -74.5), (-3.9, -52.6),
                (-3.1, -65.1), (-2.4, -38.4), (-1.8, -45.6), (-1.1, -3.9),
                (-0.4, -11.2), (0.3, 16.4), (1.0, 8.1), (1.7, 36.8),
                (2.5, 29.3), (3.2, 70.9), (3.9, 63.6), (4.6, 98.3),
                (5.3, 83.9), (6.1, 118.4), (6.8, 106.1), (7.5, 145.8),
                (8.2, 143.4), (8.9, 175.1), (9.4, 161.1), (9.9, 185.2),
            ], fit: true), number: "Figure 5.1", caption: "Daily mean uncorrected residual against the surface anomaly lagged by τ = 6.4 h, for the shallowest node in the array. The least-squares slope is 18.1 ± 0.9 mK K^{-1} and the scatter about it is 12 mK, consistent with the 9.0 mK sample noise once daily averaging is accounted for."),
        .heading(level: 1, text: "5.2 Model comparison"),
        .paragraph("Table 5.1 sets the full model against four alternatives. M0 is the uncorrected record. M1 interpolates linearly between the two bath calibrations, which is standard practice. M2 keeps the depth-exponential surface coupling but drops ageing, supply and lag. M3 is the full model less the supply term. M5 replaces the global α with 24 free per-node offsets.", indent: false),
        .table(Table(
            number: "Table 5.1",
            caption: "Model comparison over the 213 d holdout window. R^{2} is computed against the uncorrected variance of M0; ΔAIC is relative to the best model.",
            headers: ["Model", "RMSE (mK)", "R^{2}", "ΔAIC"],
            rows: [
                ["M0 uncorrected", "45.7", "0.000", "18 960"],
                ["M1 linear in t", "32.3", "0.500", "12 040"],
                ["M2 depth-exp only", "18.2", "0.841", "5 310"],
                ["M3 full less γ", "11.1", "0.941", "290"],
                ["M4 full, eq. (3.6)", "10.6", "0.946", "0"],
                ["M5 M4 + 24 offsets", "10.4", "0.948", "31"],
            ],
            alignments: [.left, .right, .right, .right])),
        .paragraph("The full model M4 reduces error by a factor of 4.3 over the uncorrected record and by 1.72 over standard practice. M5 fits marginally better and is penalised for it; the 24 extra parameters buy 0.2 mK. We take M4 forward."),
        .paragraph("Attenuation of the fitted drift with depth follows", indent: false),
        .formula("D(z) / D(0) = e^{-z/ℓ},   ℓ = 14.6 ± 0.9 m", number: "(5.2)"),
        .paragraph("so that the per-hole residual is set almost entirely by how shallow that hole's shallowest node is. Figure 5.2 shows this: B-06, whose first node is at 12 m, carries the largest residual, and B-01, whose nodes run to 180 m, the smallest.", indent: false),
        .figure(.barChart(title: "Corrected RMSE by borehole", unit: "mK", values: [
            ("B-01", 8.9), ("B-02", 9.4), ("B-03", 10.1),
            ("B-04", 10.8), ("B-05", 11.8), ("B-06", 13.0),
        ]), number: "Figure 5.2", caption: "Post-correction RMSE per borehole, node-weighted. The whole-array figure of 10.6 mK is the node-weighted quadrature mean of these six values."),
        .heading(level: 2, text: "5.2.1 Residual structure in depth and season"),
        .paragraph("Figure 5.3 breaks the residual down by depth band and quarter. Two features stand out. Residuals fall monotonically with depth and asymptote at 8.7-9.3 mK, which is the noise floor of equation (4.2) and not a modelling failure. And every band is worst in Q3, by 1.2 to 1.5 mK, which we attribute in Section 6 to advection in the sand-gravel horizon rather than to any residual instrument term.", indent: false),
        .figure(.heatmap(
            title: "Residual RMSE (mK) by depth band and quarter",
            rowLabels: ["0-25 m", "25-50 m", "50-100 m", "100-150 m", "150-200 m"],
            colLabels: ["Q1", "Q2", "Q3", "Q4"],
            values: [
                [14.8, 13.1, 15.6, 14.2],
                [12.0, 10.9, 12.8, 11.6],
                [9.9, 9.2, 10.4, 9.7],
                [9.2, 8.8, 9.5, 9.1],
                [9.0, 8.7, 9.3, 8.9],
            ]), number: "Figure 5.3", caption: "Post-correction residual after applying equation (3.7), binned by depth and calendar quarter. The bottom two rows sit at the 9.0 mK sample-noise floor in every quarter."),
        .heading(level: 1, text: "5.3 Recovered gradient"),
        .paragraph("Fitting Γ jointly with the drift gives 31.0 ± 1.2 mK m^{-1} and T_{0} = 8.40 ± 0.06 °C. The same array processed by M1 gives 29.4 mK m^{-1}, low by 5.2 %; a single February spot log gives 29.4 mK m^{-1} as well, for the reason derived at equation (6.1). The corresponding heat flow is 89.9 ± 4.1 mW m^{-2}, against 85.3 mW m^{-2} uncorrected.", indent: false),
    ])

    // MARK: - 6

    static let discussion = Chapter(title: "6. Discussion", runningTitle: "Discussion", blocks: [
        .paragraph("Three questions follow from Section 5: which terms of (3.5) actually earn their place, how large the bias is that they remove from ordinary practice, and whether the remaining 10.6 mK is worth attacking.", indent: false, dropCap: true),
        .heading(level: 1, text: "6.1 Ablation"),
        .paragraph("Table 6.1 removes one term at a time and refits the remainder, so that each row is the best the model can do without that mechanism. The surface-coupling term is indispensable and the supply term is nearly not.", indent: false),
        .table(Table(
            number: "Table 6.1",
            caption: "Ablation sweep. Each row refits all remaining parameters from the same 40 starts. The τ row fixes the lag at zero rather than removing the term.",
            headers: ["Term dropped", "RMSE (mK)", "ΔRMSE (%)", "ΔAIC"],
            rows: [
                ["none, full model", "10.6", "0", "0"],
                ["α surface coupling", "45.1", "+325", "18 410"],
                ["Γ gradient", "24.3", "+129", "6 040"],
                ["τ lag, set to 0", "14.8", "+40", "1 640"],
                ["β log ageing", "13.9", "+31", "1 180"],
                ["γ supply", "11.1", "+5", "290"],
            ],
            alignments: [.left, .right, .right, .right])),
        .paragraph("The γ row reproduces model M3 of Table 5.1 exactly, as it must. Its ΔAIC of 290 is nonetheless decisive at this sample size, and we keep the term.[^With N = 1.91 × 10^{6} even a 0.5 mK improvement clears any information criterion easily. We report the ablation in mK as well as ΔAIC precisely so the reader can judge whether a term is significant and whether it matters, which are different questions.] The lag term is the one most often omitted in the literature and the third most important here."),
        .heading(level: 1, text: "6.2 Bias in ordinary practice"),
        .paragraph("A gradient measured from a single spot log between depths z_{1} and z_{2} inherits whatever drift difference exists between those depths at the moment of logging. From (3.5), with the ageing and supply terms common to both depths and therefore cancelling,", indent: false),
        .formula("ΔΓ ≈ α ΔT_{s} ( e^{-z_{1}/ℓ} - e^{-z_{2}/ℓ} ) / (z_{2} - z_{1})", number: "(6.1)"),
        .paragraph("For the B-05 interval, z_{1} = 15 m and z_{2} = 92 m, logged in February when ΔT_{s} = -8.6 K, this gives -1.6 mK m^{-1}, or -5.2 % of Γ. That is precisely the discrepancy between the joint estimate of Section 5.3 and the spot-log value, and it explains the observation quoted in Section 1 without appealing to any property of the rock.", indent: false),
        .paragraph("The same expression shows why logging in April or October is good practice: ΔT_{s} passes through zero twice a year and the bias vanishes with it. It also shows why averaging two logs six months apart works, and why averaging two logs three months apart does not."),
        .heading(level: 2, text: "6.2.1 Phase as an independent check"),
        .paragraph("The ground term of (3.2) carries a phase lag that the drift term does not. Peak temperature at depth z arrives", indent: false),
        .formula("t_{lag} = z / (d ω)", number: "(6.2)"),
        .paragraph("after the surface peak, which for z = 10 m and the annual period is 173 d. Figure 3.1 shows the corrected 10 m trace peaking in the first half of January against a surface peak in late July, and the measured lag is 171 ± 6 d.[^Measured by cross-correlation of the corrected daily means against the surface record over both years, with the 95 % interval from the same moving-block bootstrap used in Table 3.1.] The uncorrected trace at the same node peaks 38 d earlier, because the in-phase drift term drags it toward the surface signal.", indent: false),
        .paragraph("Averaged over a full year the drift contributes nothing to the mean, since", indent: false),
        .formula("D̄(z) = (1/T) ∫ D(z, t) dt → β ln(1 + t/t_{0}) as T → 1 yr", number: "(6.3)"),
        .paragraph("and only the monotonic ageing survives. This is why annual mean profiles are more robust than the instantaneous ones, and why the 34.0 mK of ageing is the term that matters for any multi-year comparison.", indent: false),
        .figure(.lineChart(
            title: "Node B-05 at 15 m: raw, corrected and reference (°C)",
            xLabels: ["Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
            series: [
                ("Raw", [8.86, 8.94, 9.00, 9.03, 9.01, 8.96, 8.87, 8.77, 8.70, 8.69]),
                ("Corrected", [8.96, 8.98, 8.97, 8.93, 8.88, 8.83, 8.79, 8.76, 8.77, 8.80]),
                ("Reference RS-4", [8.95, 8.99, 8.96, 8.94, 8.87, 8.84, 8.80, 8.75, 8.78, 8.81]),
            ]), number: "Figure 6.1", caption: "Ten months of the holdout window at the 15 m node in B-05. The raw trace swings 340 mK peak-to-peak and peaks in June; the ground signal at this depth permits 214 mK and must peak in April. After correction the trace tracks the independently calibrated reference string to within 11 mK."),
        .heading(level: 1, text: "6.3 Is the remaining error worth attacking?"),
        .paragraph("Probably not by better modelling. The residual of 10.6 mK stands at 1.18 × the 9.0 mK sample noise, and Figure 7.1 shows that the largest identified contributor - transfer error from the calibration bath - is a property of the metrology chain rather than of the field record.[^A 3.1 mK bath-transfer systematic contributes 31 % of residual variance because the other terms are individually small, not because 3.1 mK is large. Halving it would take the residual to 9.8 mK.] Reducing it means a better bath, not a better equation.", indent: false),
    ])

    // MARK: - 7

    static let limitations = Chapter(title: "7. Limitations", runningTitle: "Limitations", blocks: [
        .paragraph("The correction of equation (3.6) is a model of one installation at one site over 579 d, and several of its assumptions are load-bearing.", indent: false, dropCap: true),
        .bullets([
            "**Single completion type.** All six holes use the same casing, grout and cable bundle. ℓ = 14.6 ± 0.9 m is a property of that completion, not of the ground, and there is no reason to expect it to transfer to an open hole or to a directly buried sensor.",
            "**No advective term.** Equation (3.1) assumes pure conduction. The 19-38 m sand-gravel horizon is transmissive and Figure 5.3 shows the Q3 penalty this exacts on every depth band, including bands below the aquifer.[^Slug tests in B-05 give a transmissivity of 4.1 × 10^{-4} m^{2} s^{-1} in the sand-gravel unit, three orders above the surrounding clay. An advective term is the obvious next extension and we have deliberately not fitted one here, since with a single aquifer we could not distinguish it from a change in ℓ.]",
            "**Fixed t_{0}.** The ageing timescale is set to 30 d on the manufacturer's bench data rather than fitted. Allowing it to float moves β by 18 % and improves RMSE by 0.1 mK, which we judged not worth the parameter.",
            "**Surface forcing from one station.** ΔT_{s} comes from a single screened station at the grid centre. Across the 1.4 km^{2} field the winter inversion produces lateral gradients of up to 1.8 K, which appear in the residual as an unmodelled per-hole offset.[^Compare *Mbeki and Sandoval (2022)*, who required four surface stations over a comparable footprint before the per-hole offsets became statistically indistinguishable from zero.]",
            "**Two years is short for a log term.** β is constrained by less than two e-folds of ln(1 + t/t_{0}) beyond the first month. Extrapolating the 34.0 mK of ageing to a ten-year deployment is not defensible from this record alone.",
        ]),
        .heading(level: 1, text: "7.1 Error budget"),
        .paragraph("Figure 7.1 apportions the residual variance of 10.6 mK among the terms we can name. The shares are estimated by removing each source in turn from a forward Monte Carlo of the metrology chain, and they sum to 100 % by construction, so any unmodelled mechanism is hiding inside the 16 % assigned to advection.", indent: false),
        .figure(.pie(title: "Residual error budget, share of variance", slices: [
            ("Bath transfer", 31),
            ("Fibre bend loss", 22),
            ("Digitiser quantisation", 17),
            ("Unmodelled advection", 16),
            ("Clock drift", 8),
            ("Other", 6),
        ]), number: "Figure 7.1", caption: "Apportionment of the 10.6 mK post-correction residual by variance share. Bath transfer at 31 % is the 3.1 mK disagreement between the pre- and post-deployment calibrations of reference string RS-4."),
        .paragraph("Fibre bend loss at 22 % is the term most amenable to a field fix: 19 of the 24 nodes share a single loop, and the two splice enclosures at B-04 carry a measured 0.31 dB excess.[^Excess loss measured by OTDR on 2025-03-14, trace OT-2025-0314-B04. The Raman ratio is first-order insensitive to loss, but not to loss that differs between the Stokes and anti-Stokes windows, which is what a tight bend produces.] Re-splicing would be cheaper than any of the modelling refinements suggested above.", indent: false),
    ])

    // MARK: - 8

    static let conclusions = Chapter(title: "8. Conclusions", runningTitle: "Conclusions", blocks: [
        .paragraph("Instrument drift in a grouted borehole array is not noise. It is a structured, depth-dependent, seasonally forced signal that shares a spectrum with the physics it contaminates, and it can be separated from that physics only by exploiting the fact that the two attenuate over different length scales.", indent: false, dropCap: true),
        .paragraph("For the Kolbeck Ridge array the ratio of those scales is ℓ/d = 4.36, and it is sufficient. A five-parameter drift model fitted jointly with the ground model across all 24 nodes and 2.00 × 10^{6} samples reduces whole-array error against an independently calibrated reference from 45.7 mK to 10.6 mK, a factor of 4.3, with R^{2} = 0.946. The residual sits at 1.18 × the 9.0 mK sample-noise floor and is dominated by metrology rather than by any remaining structure in the record."),
        .paragraph("Three practical consequences follow. First, a two-point bath interpolation - still the default in most field protocols - leaves 32.3 mK on the table and misassigns 34.0 mK of interrogator ageing to the sensors. Second, a single spot log biases the recovered gradient by α ΔT_{s} (e^{-z_{1}/ℓ} - e^{-z_{2}/ℓ})/(z_{2} - z_{1}), which at Kolbeck Ridge in February is -1.6 mK m^{-1} or 5.2 % of Γ; logging in April or October removes it. Third, the lag τ = 6.4 ± 0.5 h, routinely set to zero, is the third most important term in the model and its omission inflates the residual by 40 %."),
        .paragraph("The recovered gradient is Γ = 31.0 ± 1.2 mK m^{-1} and the surface heat flow 89.9 ± 4.1 mW m^{-2}, both 5 % above the values the same array yields uncorrected. For a regional heat-flow compilation that difference is larger than the quoted uncertainty on most of its entries.[^We are preparing a reanalysis of the 61 shallow-hole entries in the national compilation for which raw time series survive; a preliminary pass suggests a mean upward revision of 3.8 mW m^{-2}.]"),
        .space(6),
        .paragraph("**Acknowledgements.** Drilling was funded under IAG grant 2023-KR-14. We thank the Kolbeck estate for site access across two winters, and the national laboratory metrology group for the bath calibrations of reference string RS-4.", indent: false),
    ])

    // MARK: - References

    static let references = Chapter(title: "References", runningTitle: "References", blocks: [
        .verse([
            "Aldiss, R. and Mbeki, T. (2019). Diurnal drift in fibre-optic",
            "    thermometry. *Journal of Applied Geothermics*, 44(3),",
            "    210-228.",
            "",
            "Ferreira-Oduya, L. (2022). Grout conductivity contrast and the",
            "    apparent depth scale of cable conduction. *Borehole",
            "    Geophysics Letters*, 9(1), 33-47.",
            "",
            "Halvorsen, K. and Prieto, J. (2021). Reference-cell ageing in",
            "    Raman interrogators: a population study of 31 units.",
            "    *Review of Field Instrumentation*, 88, 114502.",
            "",
            "Institute of Applied Geophysics (2024). Kolbeck Ridge interim",
            "    report. Report AG-2024-071, Institute of Applied",
            "    Geophysics, 62 pp.",
            "",
            "Kastrup, M. (2018). Weighted least squares for correlated",
            "    instrument error. *Computational Geoscience Notes*,",
            "    12(4), 401-419.",
            "",
            "Lindqvist, A., Ferreira-Oduya, L. and Rahim Anand, S. (2023).",
            "    Divided-bar measurements on the Kolbeck gneiss.",
            "    *Nordic Journal of Rock Physics*, 31(2), 88-101.",
            "",
            "Mbeki, T. and Sandoval, P. (2022). How many surface stations",
            "    does a borehole array need? *Journal of Applied",
            "    Geothermics*, 47(2), 155-173.",
            "",
            "Okonjo, F. (2014). The redundant-sensor method for borehole",
            "    drift correction and its failure under advection.",
            "    *Geothermal Measurement*, 22(1), 5-24.",
            "",
            "Prieto, J. (2017). Sequential versus joint estimation of",
            "    gradient and drift. *Geothermal Measurement*, 25(3),",
            "    201-217.",
            "",
            "Rahim Anand, S. (2025). Moving-block bootstrap intervals for",
            "    long instrument records. *Computational Geoscience",
            "    Notes*, 19(1), 12-31.",
            "",
            "Sandoval, P. and Vik, H. (2020). A conduction model for",
            "    enclosure-mediated sensor drift. *Review of Field",
            "    Instrumentation*, 87, 094701.",
            "",
            "Vik, H. (2016). Optical time-domain reflectometry as a",
            "    quality check on distributed thermometry. *Borehole",
            "    Geophysics Letters*, 3(2), 61-78.",
        ]),
    ])
}
