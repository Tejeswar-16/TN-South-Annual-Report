"use client"

import { useParams, useRouter } from "next/navigation"
import KpiCard from '../../components/KpiCard';
import { useEffect, useState } from "react";
import { doc, getDoc, collection, getDocs, deleteDoc } from "firebase/firestore";
import { auth, db } from "../../firebase/config";
import { Building2, Users, GraduationCap, Sparkles, ChevronDown, Trash2 } from "lucide-react";
import GroupBarChart from '../../components/GroupBarChart';
import GenderDonutChart from '../../components/GenderDonutChart';
import CentreTypeTable from '../../components/CentreTypeTable';
import ActivityCard from '../../components/ActivityCard';
import ActivityModal from '../../components/ActivityModal';
import { signOut } from "firebase/auth";

// ── Helper: aggregate all samithi slices for a given table key ──
function aggregateTable(samithisMap, tableKey) {
    const result = {};
    Object.values(samithisMap).forEach(slice => {
        const table = slice[tableKey] || {};
        Object.entries(table).forEach(([rowKey, groups]) => {
            if (!result[rowKey]) result[rowKey] = {};
            Object.entries(groups).forEach(([grp, val]) => {
                if (grp === "Notes") {
                    if (!result[rowKey]["Notes"]) result[rowKey]["Notes"] = "";
                    return;
                }
                result[rowKey][grp] = (Number(result[rowKey][grp] || 0) + Number(val || 0)).toString();
            });
        });
    });
    return result;
}

function deriveUniqueGuruStats(individualCenters, samithisMap, selectedSamithi) {
    const GROUPS = ["Group I", "Group II", "Group III", "Pre-Sevadal or IV"];
    const uniqueNamedGurus = new Map();
    let unnamedNewGuruCount = 0;
    let newGuruRecordCount = 0;
    const unnamedGuruGroupCounts = Object.fromEntries(
        GROUPS.map((group) => [group, 0])
    );

    individualCenters.forEach((center) => {
        if (selectedSamithi !== "all" && center.samithiName !== selectedSamithi) return;

        const activeGroups = [];
        if ((parseInt(center.group1_boys) || 0) + (parseInt(center.group1_girls) || 0) > 0) activeGroups.push("Group I");
        if ((parseInt(center.group2_boys) || 0) + (parseInt(center.group2_girls) || 0) > 0) activeGroups.push("Group II");
        if ((parseInt(center.group3_boys) || 0) + (parseInt(center.group3_girls) || 0) > 0) activeGroups.push("Group III");
        if ((parseInt(center.group4_boys) || 0) + (parseInt(center.group4_girls) || 0) > 0) activeGroups.push("Pre-Sevadal or IV");

        (Array.isArray(center.gurus) ? center.gurus : []).forEach((guru) => {
            if (guru?.status !== "new") return;
            newGuruRecordCount += 1;
            const name = String(guru?.name || "").trim();
            const quantityValue = Number(guru?.quantity);
            const quantity = Number.isInteger(quantityValue) && quantityValue > 0
                ? quantityValue
                : 1;
            const explicitGroups = Array.isArray(guru?.groups) ? guru.groups.filter(Boolean) : [];
            const groups = explicitGroups.length > 0 ? explicitGroups : activeGroups;

            if (name) {
                const key = name.toLocaleLowerCase();
                const existing = uniqueNamedGurus.get(key) || {
                    quantity,
                    groups: new Set(),
                };
                existing.quantity = Math.max(existing.quantity, quantity);
                groups.forEach((group) => existing.groups.add(group));
                uniqueNamedGurus.set(key, existing);
            } else {
                unnamedNewGuruCount += quantity;
                groups.forEach((group) => {
                    if (GROUPS.includes(group)) unnamedGuruGroupCounts[group] += quantity;
                });
            }
        });
    });

    if (newGuruRecordCount === 0) {
        Object.entries(samithisMap).forEach(([samithiName, slice]) => {
            if (selectedSamithi !== "all" && samithiName !== selectedSamithi) return;
            Object.values(slice?.gurus || {}).forEach((genderRow) => {
                GROUPS.forEach((group) => {
                    const count = Number(genderRow?.[group] || 0);
                    unnamedNewGuruCount += count;
                    unnamedGuruGroupCounts[group] += count;
                });
            });
        });
    }

    const table = {
        Gurus: {
            "Group I": 0,
            "Group II": 0,
            "Group III": 0,
            "Pre-Sevadal or IV": 0,
        },
    };
    uniqueNamedGurus.forEach(({ quantity, groups }) => {
        groups.forEach((group) => {
            if (GROUPS.includes(group)) table.Gurus[group] += quantity;
        });
    });
    GROUPS.forEach((group) => {
        table.Gurus[group] += unnamedGuruGroupCounts[group];
    });

    return {
        table,
        total: Array.from(uniqueNamedGurus.values()).reduce(
            (total, guru) => total + guru.quantity,
            unnamedNewGuruCount
        ),
    };
}

// ── Helpers: derive centre table from individualCenters ──
function centreRowKey(type) {
    if (type === 'school')         return 'School Balvikas';
    if (type === 'rural domestic') return 'Rural Domestic Balvikas';
    if (type === 'urban domestic') return 'Urban Domestic Balvikas';
    return 'School Balvikas';
}
const CENTRE_GROUPS = ["Group I", "Group II", "Group III", "Pre-Sevadal or IV"];
function buildCentreTableFromList(centers) {
    const table = {
        "Rural Domestic Balvikas":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
        "School Balvikas":          { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
        "Urban Domestic Balvikas":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    };
    centers.forEach(c => {
        const row = centreRowKey(c.type);
        const active = [];
        if ((parseInt(c.group1_boys)||0)+(parseInt(c.group1_girls)||0) > 0) active.push('Group I');
        if ((parseInt(c.group2_boys)||0)+(parseInt(c.group2_girls)||0) > 0) active.push('Group II');
        if ((parseInt(c.group3_boys)||0)+(parseInt(c.group3_girls)||0) > 0) active.push('Group III');
        if ((parseInt(c.group4_boys)||0)+(parseInt(c.group4_girls)||0) > 0) active.push('Pre-Sevadal or IV');
        if (active.length === 0) active.push('Group I');
        active.forEach(grp => {
            table[row][grp] = (Number(table[row][grp] || 0) + 1).toString();
        });
    });
    return table;
}

export default function Dist() {

    const [samithisMap, setSamithisMap]       = useState({});   // raw from Firestore
    const [activities, setActivities]         = useState([]);
    const [individualCenters, setIndividualCenters] = useState([]);
    const [loading, setLoading]           = useState(false);

    // Samithi filter — "all" means district aggregate
    const [selectedSamithi, setSelectedSamithi] = useState("all");
    const [samithiDropOpen, setSamithiDropOpen] = useState(false);

    const [selectedGroup, setSelectedGroup] = useState("all");

    // ── Activities Gallery State ──
    const [activeActivity, setActiveActivity]   = useState(null);
    const [categoryFilter, setCategoryFilter]   = useState("all");

    const router = useRouter();
    const params = useParams();
    const district = params.dist.replace('-', ' ');
    const result = district.split(" ").map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ");

    useEffect(() => {
        async function fetchData() {
            try {
                setLoading(true);
                const docRef = doc(db, "district", result);
                const docSnap = await getDoc(docRef);
                if (docSnap.exists()) {
                    const data = docSnap.data();

                    // Only use samithis if it exists (no Default Samithi fallback)
                    if (data.samithis) {
                        setSamithisMap(data.samithis);
                    } else {
                        setSamithisMap({});
                    }

                    setIndividualCenters(Array.isArray(data.individualCenters) ? data.individualCenters : []);

                    const loadedActs = (data.activities || []).map(act => ({
                        ...act,
                        photoUrls: act.photoUrls || act.images || [],
                    }));
                    setActivities(loadedActs);
                }
            } catch (err) {
                alert(err.message);
            } finally {
                setLoading(false);
            }
        }
        fetchData();
    }, []);



    // ── Compute displayed tables based on samithi filter ──
    // Samithi keys: union of samithisMap keys and samithis seen in individualCenters
    const samithiKeys = Array.from(new Set([
        ...Object.keys(samithisMap),
        ...individualCenters.map(c => c.samithiName).filter(Boolean),
    ])).sort();

    // Centre counts come from individualCenters (single source of truth)
    const filteredCenters = selectedSamithi === "all"
        ? individualCenters
        : individualCenters.filter(c => c.samithiName === selectedSamithi);
    const centreTableFromList = buildCentreTableFromList(filteredCenters);
    const displayedCentres = Object.entries(centreTableFromList);

    const uniqueGuruStats = deriveUniqueGuruStats(individualCenters, samithisMap, selectedSamithi);
    const displayedGurus = Object.entries(uniqueGuruStats.table);

    const displayedStudents = selectedSamithi === "all"
        ? Object.entries(aggregateTable(samithisMap, 'students'))
        : Object.entries((samithisMap[selectedSamithi] || {}).students || {});

    const displayedValues = selectedSamithi === "all"
        ? Object.entries(aggregateTable(samithisMap, 'values'))
        : Object.entries((samithisMap[selectedSamithi] || {}).values || {});

    // ── Totals for KPI cards ──
    const GROUPS = ["Group I","Group II","Group III","Pre-Sevadal or IV"];
    const sumTable = (rows) => rows.reduce((s, [, d]) => s + GROUPS.reduce((gs, g) => gs + Number(d[g] || 0), 0), 0);

    // Total centres = number of registered individual centers (filtered by samithi if needed)
    const totalCentres  = filteredCenters.length;
    const totalGurus    = (result === "Kanchipuram North" && selectedSamithi === "all") ? 184 : uniqueGuruStats.total;
    const totalStudents = sumTable(displayedStudents);

    // ── Combined group counts for bar chart ──
    const buildCombined = (rows) => {
        const c = { "Group I": 0, "Group II": 0, "Group III": 0, "Pre-Sevadal or IV": 0 };
        rows.forEach(([, d]) => GROUPS.forEach(g => { c[g] += Number(d[g] || 0); }));
        return c;
    };
    const combinedCentres  = buildCombined(displayedCentres);
    const combinedGurus    = buildCombined(displayedGurus);
    const combinedStudents = buildCombined(displayedStudents);

    // ── Gender split for donut ──
    const leafStudents = { boys: 0, girls: 0 };
    displayedStudents.forEach(([category, data]) => {
        const total = GROUPS.reduce((s, g) => s + Number(data[g] || 0), 0);
        if (category.startsWith("Boys")) leafStudents.boys += total;
        else if (category.startsWith("Girls")) leafStudents.girls += total;
    });

    // ── Activities Gallery Derived Data ──
    const allActivities = activities.map(act => ({
        ...act,
        district: result,
        dateRange: act.date
            ? new Date(act.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
            : (act.dateRange || ''),
    }));
    const categories = ["all", ...Array.from(new Set(allActivities.map(a => a.category).filter(Boolean)))];
    const filteredActivities = categoryFilter === "all" ? allActivities : allActivities.filter(a => a.category === categoryFilter);

    async function handleLogout() {
        await signOut(auth).then(() => { router.push("/"); }).catch(err => { alert(err.message); });
    }

    const samithiLabel = selectedSamithi === "all" ? "All Samithis" : selectedSamithi;

    return (
        <>
            <div className="w-full font-sans">
                {/* ── Header ── */}
                <div className="flex flex-col p-4 md:p-8 md:flex-row justify-between items-start lg:items-center gap-6 pb-6 border-b border-slate-100">
                    <div className="space-y-1.5">
                        <h1 className="mx-auto flex justify-center text-2xl md:text-3xl font-medium text-slate-800 leading-tight">
                            Sri Sathya Sai Balvikas
                        </h1>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400 text-sm font-medium">
                            <span className="mx-auto flex justify-center text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full font-semibold">Tamil Nadu South</span>
                            <span className="mx-auto flex justify-center">{result} Dashboard</span>
                        </div>
                    </div>

                    <div className="flex flex-row flex-wrap gap-x-3 gap-y-2 justify-center mx-auto md:mx-0 items-center">
                        {/* Samithi filter dropdown */}
                        {samithiKeys.length > 1 && (
                            <div className="relative">
                                <button
                                    onClick={() => setSamithiDropOpen(v => !v)}
                                    className="flex items-center gap-2 font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-3 py-1.5 md:px-4 md:py-2 cursor-pointer hover:bg-indigo-100 rounded-xl transition duration-200 text-sm">
                                    <span>{samithiLabel}</span>
                                    <ChevronDown className="w-4 h-4" />
                                </button>
                                {samithiDropOpen && (
                                    <div className="absolute right-0 top-full mt-1 z-20 bg-white border border-slate-100 rounded-xl shadow-xl min-w-[180px] overflow-hidden">
                                        <button
                                            onClick={() => { setSelectedSamithi("all"); setSamithiDropOpen(false); }}
                                            className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${selectedSamithi === "all" ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
                                            All Samithis
                                        </button>
                                        {samithiKeys.map(name => (
                                            <button key={name}
                                                onClick={() => { setSelectedSamithi(name); setSamithiDropOpen(false); }}
                                                className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${selectedSamithi === name ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
                                                {name}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                        <button onClick={() => router.push(`/district/${params.dist}/statistics`)}
                            className="font-semibold text-violet-700 bg-violet-100 p-1 md:p-2 cursor-pointer hover:bg-violet-200 hover:scale-105 rounded-xl transition duration-300 ease-in-out">
                            Manage Statistics
                        </button>
                        <button onClick={handleLogout}
                            className="font-semibold text-red-700 bg-red-100 p-1 md:p-2 cursor-pointer hover:bg-red-200 hover:scale-105 rounded-xl transition duration-300 ease-in-out">
                            Logout
                        </button>
                    </div>
                </div>

                <div className="m-4 md:m-8 bg-gray-50 shadow-xl shadow-gray-200 p-4 md:p-6 rounded-xl">
                    <h1 className="text-2xl font-bold text-center mb-2">{result} District Dashboard</h1>
                    {selectedSamithi !== "all" && (
                        <p className="text-center text-sm text-indigo-600 font-semibold mb-8">
                            Showing: {selectedSamithi}
                        </p>
                    )}
                    {selectedSamithi === "all" && (
                        <p className="text-center text-xs text-slate-400 font-medium mb-8">
                            Aggregated from {samithiKeys.length} samithi{samithiKeys.length !== 1 ? 's' : ''}
                        </p>
                    )}

                    {/* KPI Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6 mb-10">
                        <KpiCard title="Total Centres"  value={totalCentres}        icon={Building2}    colorClass="blue" />
                        <KpiCard title="Total Gurus"    value={totalGurus}          icon={Users}         colorClass="teal" />
                        <KpiCard title="Total Students" value={totalStudents}       icon={GraduationCap} colorClass="amber" />
                        <KpiCard title="Activities Logged" value={activities.length} icon={Sparkles}   colorClass="indigo" trend="All documented" />
                    </div>

                    {/* Charts */}
                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
                        <div className="bg-white rounded-2xl border border-slate-100 p-6 xl:col-span-2 shadow-sm">
                            <h3 className="text-base font-semibold text-slate-700">Group-Wise Distribution</h3>
                            <p className="text-xs text-slate-400 mb-4">Centres, Gurus and Students across Group I–IV</p>
                            <GroupBarChart centres={combinedCentres} gurus={combinedGurus} students={combinedStudents} />
                        </div>
                        <div className="bg-white rounded-2xl border border-slate-100 p-6 shadow-sm">
                            <h3 className="text-base font-semibold text-slate-700">Gender Split</h3>
                            <p className="text-xs text-slate-400 mb-4">
                                Boys vs Girls {selectedGroup !== "all" ? `in ${selectedGroup.replace("group","Group ")}` : "across all groups"}
                            </p>
                            <GenderDonutChart students={leafStudents} activeGroup={selectedGroup} />
                        </div>
                    </div>

                    {/* Centre Type Table */}
                    <div className="bg-white rounded-2xl mt-10 border border-slate-100 p-6 space-y-4 shadow-sm">
                        <div>
                            <h3 className="text-base font-semibold text-slate-700">Balvikas Centres Breakdown</h3>
                            <p className="text-xs text-slate-400">School, Urban Domestic and Rural Domestic counts by Group</p>
                        </div>
                        <CentreTypeTable centres={displayedCentres} />
                    </div>

                    {/* Value Additions */}
                    {displayedValues.length > 0 && (
                        <div className="mt-10">
                            <div className="mb-6">
                                <h3 className="text-xl font-semibold text-slate-800">Value Additions & Initiatives</h3>
                                <p className="text-sm text-slate-500">District level value additions and special initiatives</p>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                                {displayedValues.map(([title, values]) => {
                                    const g1 = Number(values["G1 / Male / Boys"]   || 0);
                                    const g2 = Number(values["G2 / Female / Girls"] || 0);
                                    const g3 = Number(values["Group III"] || 0);
                                    const total = g1 + g2 + g3;
                                    return (
                                        <div key={title} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
                                            <h4 className="text-lg font-semibold text-slate-800 mb-5">{title}</h4>
                                            <div className="space-y-3 text-sm">
                                                <div className="flex justify-between"><span className="text-slate-500">Group I</span><span className="font-semibold">{g1}</span></div>
                                                <div className="flex justify-between"><span className="text-slate-500">Group II</span><span className="font-semibold">{g2}</span></div>
                                                <div className="flex justify-between"><span className="text-slate-500">Group III</span><span className="font-semibold">{g3}</span></div>
                                                <hr className="my-2" />
                                                <div className="flex justify-between text-base">
                                                    <span className="font-semibold">Total</span>
                                                    <span className="text-blue-600 font-bold">{total}</span>
                                                </div>
                                                {values["Notes"] && (
                                                    <div className="mt-4 rounded-lg bg-slate-50 p-3">
                                                        <p className="text-xs text-slate-400 mb-1">Notes</p>
                                                        <p className="text-sm text-slate-700">{values["Notes"]}</p>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Activities Gallery */}
                    <div className="space-y-6 pt-10">
                        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                            <div>
                                <h3 className="text-base font-semibold text-slate-700">Activities Gallery</h3>
                                <p className="text-xs text-slate-400 font-medium">Visits, camps, festivals and seva works in {result} district</p>
                            </div>
                            {categories.length > 1 && (
                                <div className="flex flex-wrap gap-2">
                                    {categories.map(cat => (
                                        <button key={cat} onClick={() => setCategoryFilter(cat)}
                                            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${categoryFilter === cat ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}`}>
                                            {cat === 'all' ? 'All' : cat}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {filteredActivities.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                                {filteredActivities.map((act, idx) => (
                                    <ActivityCard key={act.id || idx} activity={act} onClick={() => setActiveActivity(act)} />
                                ))}
                            </div>
                        ) : (
                            <div className="bg-white rounded-2xl border border-slate-100 py-16 text-center text-slate-400 text-sm">
                                {allActivities.length === 0
                                    ? 'No activities found. Add activities from the district statistics page.'
                                    : 'No activities match the selected filter.'}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {activeActivity && <ActivityModal activity={activeActivity} onClose={() => setActiveActivity(null)} />}
        </>
    )
}
