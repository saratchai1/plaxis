"""Render local figures solely from the recorded numerical fields, never from grader files."""

import json
import re
from argparse import ArgumentParser
from datetime import datetime
from hashlib import sha256
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import numpy as np
from matplotlib import pyplot as plt
from matplotlib.tri import Triangulation

plt.rcParams.update(
    {
        "figure.facecolor": "#f7f9fc",
        "font.size": 10,
        "axes.titlesize": 11,
        "axes.titleweight": "bold",
        "axes.titlepad": 10,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.edgecolor": "#a0b4c7",
        "axes.labelcolor": "#253756",
        "text.color": "#17243f",
        "axes.grid": False,
        "lines.linewidth": 1.4,
    }
)
COLORS = ["#15799a", "#cf691b", "#20834f"]


def frame(title, rows=1, cols=2):
    fig, axes = plt.subplots(
        rows, cols, figsize=(11, 4.1 * rows), layout="constrained", squeeze=False
    )
    fig.suptitle(title, fontsize=14, fontweight="bold")
    return fig, axes.ravel()


def fields(folder, metadata):
    info = metadata.get("fields")
    if not info:
        return {}
    if info["file"] != "fields-2.npz":
        raise ValueError("Unexpected field path")
    data = folder / "fields-2.npz"
    if sha256(data.read_bytes()).hexdigest() != info["sha256"]:
        raise ValueError("Field digest mismatch")
    with np.load(data, allow_pickle=False) as source:
        return {k: source[k] for k in source.files}


def task_plot(slug, ev, raw):
    if slug == "gvda-site-response":
        fig, axes = frame(
            "Garner Valley  •  computed surface acceleration", rows=2, cols=1
        )
        for ax, key, load, color in zip(
            axes, ["gvda_E", "gvda_N"], ev["loads"], COLORS
        ):
            trace = raw[key]
            t = np.arange(trace.size) * load["dt"]
            ax.plot(t, trace, color=color, lw=0.7)
            ax.set(ylabel="Acceleration [g]", xlabel="Elapsed time [s]", xlim=(0, 25))
            ax.set_title(
                f"{key[-1]} component    /    peak {abs(trace).max():.4g} g", loc="left"
            )
        return fig
    if slug == "slope-griffiths-lane":
        fig, axes = frame(
            "Griffiths–Lane  •  last equilibrated state, undeformed coordinates",
            3 if "slope_plastic_shear" in raw else 2,
            1,
        )
        fig.set_size_inches(11, 2.7 * len(axes))
        xy = raw["slope_xy_m"]
        a, b, c, d, e, f = raw["slope_cells"].T
        children = np.hstack(
            [np.array(k) for k in [(a, d, f), (b, e, d), (c, f, e), (d, e, f)]]
        ).T
        disp = np.linalg.norm(raw["slope_ux_uy_m"], axis=1) * 1000
        stress = raw["slope_xx_yy_xy_zz_kPa"][:, 1].reshape(-1, 3).mean(axis=1)
        img = axes[0].tripcolor(
            *xy.T, children, disp, shading="gouraud", cmap="viridis"
        )
        fig.colorbar(img, ax=axes[0], label="Displacement [mm]")
        img = axes[1].tripcolor(
            *xy.T, raw["slope_cells"][:, :3], facecolors=stress, cmap="magma"
        )
        fig.colorbar(img, ax=axes[1], label="Vertical stress [kPa]")
        if len(axes) == 3:
            shear = raw["slope_plastic_shear"].reshape(-1, 3).mean(axis=1) * 100
            img = axes[2].tripcolor(
                *xy.T, raw["slope_cells"][:, :3], facecolors=shear, cmap="plasma"
            )
            fig.colorbar(img, ax=axes[2], label="Plastic shear strain [%]")
        for ax in axes:
            ax.set(
                aspect="equal", xlabel="Horizontal distance [m]", ylabel="Elevation [m]"
            )
        return fig
    if "triangles" in raw and "footing" in slug:
        xy = raw["xy"]
        tri = Triangulation(*xy.T, raw["triangles"])
        tags = [t for t in ["rough", "smooth"] if t + "_stress" in raw]
        fig, axes = frame(
            slug.replace("-", " ").title()
            + "  •  raw limit analysis\nCell stresses may oscillate. Use only for numerical diagnosis.",
            rows=len(tags),
        )
        for i, tag in enumerate(tags):
            stress = raw[tag + "_stress"]
            # Compression-positive mean and half-difference are the first two unknowns.
            for j, (label, val) in enumerate(
                [("Vertical", stress[:, 0] - stress[:, 1]), ("Shear", stress[:, 2])]
            ):
                ax = axes[2 * i + j]
                plot = ax.tripcolor(
                    tri, facecolors=val, cmap="coolwarm" if j else "viridis"
                )
                ax.set(
                    title=f"{tag.title()} contact  /  {label.lower()} stress",
                    xlabel="Horizontal coordinate [m]",
                    ylabel="Depth [m]",
                    ylim=(4, 0),
                    xlim=(max(-4, xy[:, 0].min()), 4),
                    aspect="equal",
                )
                fig.colorbar(plot, ax=ax, label="Stress [kPa]")
        return fig
    if slug.startswith("terzaghi"):
        both = slug.endswith("drainage")
        ramp = slug.endswith("loading")
        times = [0.25, 1] if both else ([0.5, 1, 3] if ramp else [0.5, 2, 10])
        fig, axes = frame(
            slug.replace("-", " ").title() + "  •  excess pressure and settlement"
        )
        for i, t in enumerate(times):
            p = np.r_[0, raw[f"pressure_{i}"]]
            if both:
                p = np.r_[p, 0]
            z = np.linspace(0, 8 if both else 10, len(p))
            axes[0].plot(p, z, color=COLORS[i], label=f"{t:g} yr")
        axes[0].set(ylabel="Depth [m]", xlabel="Excess pressure [kPa]")
        axes[0].invert_yaxis()
        for ix, run in enumerate(ev["refinement"]):
            y = [s for k, s in run["quantities"].items() if k.startswith("settlement")]
            axes[1].plot(
                times, y, "o--", color=COLORS[ix], label=f"{run['elements']} elements"
            )
        axes[1].set(xlabel="Elapsed time [yr]", ylabel="Downward settlement [m]")
        for ax in axes:
            ax.legend(frameon=False)
        return fig
    if "historyDayLoadVacuumSettlement_m" in ev:
        fig, axes = frame("SBIA • predicted vacuum consolidation")
        day, q, suction, *settlements = np.asarray(
            ev["historyDayLoadVacuumSettlement_m"]
        ).T
        for series, name, color in zip(
            [q, suction], ["Surcharge", "Suction magnitude"], COLORS
        ):
            axes[0].plot(day, series, "o--", label=name, color=color)
        for settlement, depth, color in zip(settlements, [0, 3, 6], COLORS):
            axes[1].plot(
                day, settlement * 1000, "o--", label=f"{depth} m depth", color=color
            )
        for ax in axes:
            ax.set_xlabel("Elapsed time [days]")
            ax.legend(frameon=False)
        axes[0].set_ylabel("Pressure [kPa]")
        axes[1].set_ylabel("Settlement [mm]")
        return fig
    if "historyHeightRatioSettlement" in ev:
        spatial = "H4_displacement_m" in raw
        fig, axes = frame(
            "Muar  •  predicted construction response", rows=2 if spatial else 1
        )
        if spatial:
            x = raw["x_m"]
            z = raw["depth_m"]
            for ax, field, label in [
                (axes[2], 1000 * raw["H4_displacement_m"][:, :, 1], "Settlement [mm]"),
                (axes[3], raw["H4_excess_kPa"], "Excess pressure [kPa]"),
            ]:
                img = ax.pcolormesh(x, z, field, shading="gouraud", cmap="viridis")
                ax.set(
                    title="4 m fill stage",
                    ylabel="Depth [m]",
                    xlabel="Distance from centre [m]",
                )
                ax.invert_yaxis()
                fig.colorbar(img, ax=ax, label=label)
        H, R, U = np.asarray(ev["historyHeightRatioSettlement"]).T
        axes[0].plot(U * 1000, H, "o-", color=COLORS[0])
        axes[0].set(xlabel="End-of-stage settlement [mm]", ylabel="Fill height [m]")
        axes[1].plot(H, R, "o-", color=COLORS[1])
        axes[1].axhline(1, linestyle="--", color="#2d3540")
        axes[1].set(xlabel="Fill height [m]", ylabel="Trial arc moment ratio")
        return fig


def render(root):
    dest = root / "figures"
    dest.mkdir(exist_ok=True)
    history = json.loads((root / "history.json").read_text())
    summary = []
    generated = []
    for task in history["tasks"]:
        if task["status"] != "GRADED":
            continue
        slug = task["id"]
        if not re.fullmatch("[a-z0-9-]+", slug):
            raise ValueError("Unexpected id")
        directory = root / slug / "output"
        ev = json.loads((directory / "evidence.json").read_text())
        if ev.get("converged") is not True or ev["task"] != slug:
            raise ValueError("Invalid evidence")
        fig = task_plot(slug, ev, fields(directory, ev))
        if fig is not None:
            fig.savefig(dest / f"{slug}.png", dpi=145)
            plt.close(fig)
            generated.append(slug)
        if task["tier"] == "B":
            for key, error in task["errors"].items():
                if error.get("relative") is None:
                    continue
                value = ev["refinement"][-1]["quantities"][key]
                summary.append(
                    (
                        slug + " / " + key,
                        100 * abs(error["relative"]),
                        100 * abs(ev["delta"][key] / value) if value else np.nan,
                    )
                )
    if summary:
        fig, axes = frame("Tier B  •  graded numerical quantities", 1, 1)
        ax = axes[0]
        y = np.arange(len(summary))
        labels, errors, deltas = zip(*summary)
        ax.barh(
            y - 0.15,
            errors,
            0.3,
            label="Absolute relative grading error",
            color=COLORS[0],
        )
        ax.barh(
            y + 0.15,
            deltas,
            0.3,
            label="Change from first level / final estimate",
            color=COLORS[1],
        )
        ax.set_yticks(y, labels, fontsize=8)
        ax.set_xlabel("Percent")
        ax.legend(frameon=False, fontsize=8)
        fig.savefig(dest / "tier-b-comparison.png", dpi=145)
        plt.close(fig)
        generated.append("tier-b-comparison")
    print(dest, *generated, sep="\n")


if __name__ == "__main__":
    p = ArgumentParser(description=__doc__)
    p.add_argument("run", type=Path, nargs="?")
    root = p.parse_args().run
    if root is None:
        repo = Path(__file__).resolve().parents[2]
        report = json.loads((repo / "reports/benchmark-summary.json").read_text())
        key = datetime.fromisoformat(report["timestamp"]).strftime("%Y%m%dT%H%M%S.%fZ")
        root = repo / "runs/bench" / key
    if not (root / "history.json").is_file():
        p.error(
            "Missing local history. Run bench/run.py all or pass an existing run directory."
        )
    render(root)
