"""Map pinned public site descriptions to ordinary SI earthwork profiles."""
from pathlib import Path
import hashlib
import json
from math import ceil
import re


def prepare(deck, public):
    path = Path(public)/"environment"/"data"/"problem.json"
    if path.is_symlink() or path.stat().st_size>2_000_000:
        raise ValueError("Invalid site profile file")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=deck["sha256"]:
        raise ValueError("Unexpected site data revision")
    site = json.loads(raw)
    model = dict(deck["model"])
    layers, stages = [], []
    model.update(layers=layers,stages=stages,waterDepth=-site["initial_state"]["head"],
                 pressureProfile=[[-z,u*1000] for z,u in site["pore_pressure_profile_z_kPa"]])
    wall = model["analysis"]=="excavation"
    for thickness, i in zip(site["boreholes"][0]["thicknesses"],site["layer_materials_top_down"],strict=True):
        m = site["materials"][i]
        layer = dict(thickness=thickness,gammaDry=m["gamma_unsat"]*1000,gammaSat=m["gamma_sat"]*1000)
        if wall:
            mat = m["hardening_soil"]
            layer.update(K0=mat["k0_nc"],Eur=1000*mat["eur_ref"],E50=1000*mat["e50_ref"],
                         exponent=mat["m"],reference=1000*mat["p_ref"],nu=mat["nu_ur"],
                         phi=m["phi"],cohesion=1000*m["c"])
        else:
            mat = m["soft_soil"]
            layer.update({"lambda":mat["lambda_s"],"kappa":mat["kappa_s"],"ocr":mat["ocr"],
                          "pop":1000*mat["pop"],"kv":m["k_v"]/86400,"kh":m["k_h"]/86400})
        layers.append(layer)
    volumes = {v["name"]:v for v in site["volumes"]}
    if wall:
        plate = next(v for v in site["plates"] if v["name"]==deck["wall"])
        model.update(length=-plate["lo"][1],EI=plate["e"]*1000*plate["d"]**3/(12*(1-plate["nu"]**2)))
        slabs = {v["name"]:v for v in site["plates"] if v["axis"]=="z"}
        for stage in site["stages"]:
            cuts, supports = [], []
            for change in stage["changes"]:
                name = change.split("'")[1]
                if name in volumes:
                    cuts.append(-volumes[name]["min"][2])
                if name in slabs:
                    slab=slabs[name]
                    supports.append(dict(depth=-slab["at"],stiffness=slab["e"]*1000*slab["d"]/plate["at"]))
            if cuts or supports:
                step = dict(supports=supports)
                if cuts:
                    step["cut"]=max(cuts)
                stages.append(step)
    else:
        drain = site["drains"][0]
        if drain["pattern"]!="triangular" or deck["dwConvention"] not in ("radius","diameter"):
            raise ValueError("Drain geometry unsupported")
        model.update(length=sum(v["thickness"] for v in layers),drain=dict(
            length=-drain["bottom"],spacing=drain["spacing"],smearRatio=drain["smear_ratio"],
            permeabilityRatio=drain["kh_ks"],capacity=drain["qw"]/86400,
            diameter=drain["dw"]*(2 if deck["dwConvention"]=="radius" else 1)))
        load = suction = 0.
        for stage in site["stages"]:
            for change in stage["changes"]:
                if "soil volume" in change:
                    v = volumes[change.split("'")[1]]
                    load += (v["max"][2]-v["min"][2])*site["materials"][v["material"]]["gamma_unsat"]*1000
                match = re.search(r"vacuum ([.0-9]+) kPa",change)
                if match:
                    suction = float(match[1])*1000
            if days:=stage["time_days"]:
                stages.append(dict(loadIncrement=load,vacuum=suction,seconds=days*86400,
                                   steps=ceil(days/deck["maxDays"])))
                load=0.
        if load:
            raise ValueError("Unresolved fill stage")
    return model
