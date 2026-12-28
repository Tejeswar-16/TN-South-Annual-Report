"use client"

import { useRouter } from "next/navigation";
import KpiCard from "../components/KpiCard";
import { useEffect, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { auth, db } from "../firebase/config";
import {
    Building2,
    Users,
    GraduationCap,
    Sparkles,
} from "lucide-react";
import GroupBarChart from "../components/GroupBarChart";
import GenderDonutChart from "../components/GenderDonutChart";
import CentreTypeTable from "../components/CentreTypeTable";
import ActivityCard from "../components/ActivityCard";
import ActivityModal from "../components/ActivityModal";
import { signOut } from "firebase/auth";


// ============================================================
// CONSTANTS
// ============================================================

const GROUPS = [
    "Group I",
    "Group II",
    "Group III",
    "Pre-Sevadal or IV",
];


// ============================================================
// CENTRE TYPE
// ============================================================

function centreRowKey(type) {

    const normalizedType = String(type || "")
        .trim()
        .toLowerCase();

    if (normalizedType === "school") {
        return "School Balvikas";
    }

    if (normalizedType === "rural domestic") {
        return "Rural Domestic Balvikas";
    }

    if (normalizedType === "urban domestic") {
        return "Urban Domestic Balvikas";
    }

    return "School Balvikas";
}


// ============================================================
// BUILD CENTRE TABLE FROM individualCenters
// ============================================================

function buildCentreTableFromList(centers) {

    const table = {
        "Rural Domestic Balvikas": {
            "Group I": 0,
            "Group II": 0,
            "Group III": 0,
            "Pre-Sevadal or IV": 0,
        },

        "School Balvikas": {
            "Group I": 0,
            "Group II": 0,
            "Group III": 0,
            "Pre-Sevadal or IV": 0,
        },

        "Urban Domestic Balvikas": {
            "Group I": 0,
            "Group II": 0,
            "Group III": 0,
            "Pre-Sevadal or IV": 0,
        },
    };


    centers.forEach((center) => {

        const row = centreRowKey(center.type);


        const group1 =
            Number(center.group1_boys || 0) +
            Number(center.group1_girls || 0);

        const group2 =
            Number(center.group2_boys || 0) +
            Number(center.group2_girls || 0);

        const group3 =
            Number(center.group3_boys || 0) +
            Number(center.group3_girls || 0);

        const group4 =
            Number(center.group4_boys || 0) +
            Number(center.group4_girls || 0);


        if (group1 > 0) {
            table[row]["Group I"] += 1;
        }

        if (group2 > 0) {
            table[row]["Group II"] += 1;
        }

        if (group3 > 0) {
            table[row]["Group III"] += 1;
        }

        if (group4 > 0) {
            table[row]["Pre-Sevadal or IV"] += 1;
        }


        // If no group has students, count the centre once.
        if (
            group1 === 0 &&
            group2 === 0 &&
            group3 === 0 &&
            group4 === 0
        ) {
            table[row]["Group I"] += 1;
        }
    });


    return table;
}


// ============================================================
// AGGREGATE SAMITHI DATA
//
// Example:
//
// samithis
//   Aambur
//      gurus
//      students
//
//   Karumbur
//      gurus
//      students
//
//   Masigam
//      gurus
//      students
//
// All of them are accumulated here.
// ============================================================

function aggregateSamithiTable(allDistricts, tableName) {

    const result = {};


    allDistricts.forEach((districtData) => {

        const samithis = districtData.samithis || {};


        Object.entries(samithis).forEach(
            ([samithiName, samithiData]) => {

                const table =
                    samithiData?.[tableName] || {};


                Object.entries(table).forEach(
                    ([rowKey, groups]) => {

                        if (!result[rowKey]) {
                            result[rowKey] = {};
                        }


                        Object.entries(groups || {}).forEach(
                            ([group, value]) => {

                                result[rowKey][group] =
                                    Number(
                                        result[rowKey][group] || 0
                                    ) +
                                    Number(value || 0);

                            }
                        );

                    }
                );

            }
        );

    });


    return result;
}


function deriveUniqueGuruStats(allDistricts) {
    const uniqueNamedGurus = new Map();
    let unnamedNewGuruCount = 0;
    const unnamedGuruGroupCounts = Object.fromEntries(
        GROUPS.map((group) => [group, 0])
    );

    allDistricts.forEach((districtData) => {
        const centers = Array.isArray(districtData.individualCenters)
            ? districtData.individualCenters
            : [];

        const newGuruRecords = [];

        centers.forEach((center) => {
            const activeGroups = [];
            if (Number(center.group1_boys || 0) + Number(center.group1_girls || 0) > 0) activeGroups.push("Group I");
            if (Number(center.group2_boys || 0) + Number(center.group2_girls || 0) > 0) activeGroups.push("Group II");
            if (Number(center.group3_boys || 0) + Number(center.group3_girls || 0) > 0) activeGroups.push("Group III");
            if (Number(center.group4_boys || 0) + Number(center.group4_girls || 0) > 0) activeGroups.push("Pre-Sevadal or IV");

            (Array.isArray(center.gurus) ? center.gurus : []).forEach((guru) => {
                if (guru?.status !== "new") return;
                newGuruRecords.push(guru);

                const name = String(guru?.name || "").trim();
                const explicitGroups = Array.isArray(guru?.groups)
                    ? guru.groups.filter(Boolean)
                    : [];
                const quantityValue = Number(guru?.quantity);
                const quantity = Number.isInteger(quantityValue) && quantityValue > 0
                    ? quantityValue
                    : 1;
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

        // Legacy districts without guru records use the stored samithi guru totals.
        if (newGuruRecords.length === 0) {
            Object.values(districtData.samithis || {}).forEach((samithi) => {
                Object.values(samithi?.gurus || {}).forEach((genderRow) => {
                    GROUPS.forEach((group) => {
                        const count = Number(genderRow?.[group] || 0);
                        unnamedNewGuruCount += count;
                        unnamedGuruGroupCounts[group] += count;
                    });
                });
            });
        }
    });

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
            if (GROUPS.includes(group)) {
                table.Gurus[group] += quantity;
            }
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


// ============================================================
// AGGREGATE VALUE ADDITIONS
// ============================================================

function aggregateValues(allDistricts) {

    const result = {};


    allDistricts.forEach((districtData) => {

        const samithis = districtData.samithis || {};


        Object.entries(samithis).forEach(
            ([samithiName, samithiData]) => {

                const values =
                    samithiData?.values || {};


                Object.entries(values).forEach(
                    ([metric, metricData]) => {

                        if (!result[metric]) {
                            result[metric] = {};
                        }


                        Object.entries(
                            metricData || {}
                        ).forEach(
                            ([key, value]) => {

                                if (key === "Notes") {

                                    if (value) {

                                        result[metric]["Notes"] =
                                            result[metric]["Notes"]
                                                ? result[metric]["Notes"] +
                                                  "\n" +
                                                  value
                                                : value;
                                    }

                                    return;
                                }


                                result[metric][key] =
                                    Number(
                                        result[metric][key] || 0
                                    ) +
                                    Number(value || 0);

                            }
                        );

                    }
                );

            }
        );

    });


    return result;
}


// ============================================================
// COMPONENT
// ============================================================

export default function DashboardClient() {

    const router = useRouter();


    // ========================================================
    // STATE
    // ========================================================

    const [statsCentres, setStatsCentres] = useState([]);

    const [statsGurus, setStatsGurus] = useState([]);

    const [statsStudents, setStatsStudents] = useState([]);

    const [statsValueAdditions, setStatsValueAdditions] = useState([]);

    const [activities, setActivities] = useState([]);

    const [loading, setLoading] = useState(false);

    const [selectedGroup, setSelectedGroup] = useState("all");

    const [categoryFilter, setCategoryFilter] = useState("all");

    const [activeActivity, setActiveActivity] = useState(null);

    const [totalCentres, setTotalCentres] = useState(0);

    const [totalGurusOverride, setTotalGurusOverride] = useState(null);


    const result = "Annual Report";


    // ========================================================
    // FETCH ALL DISTRICTS
    // ========================================================

    useEffect(() => {

        async function fetchData() {

            try {

                setLoading(true);


                console.log(
                    "Fetching all districts..."
                );


                // ------------------------------------------------
                // GET ALL DOCUMENTS
                // ------------------------------------------------

                const querySnapshot =
                    await getDocs(
                        collection(
                            db,
                            "district"
                        )
                    );


                console.log(
                    "District documents:",
                    querySnapshot.size
                );


                // ------------------------------------------------
                // ACCUMULATORS
                // ------------------------------------------------

                const allDistricts = [];

                const districtIds = [];

                const allCenters = [];

                const allActivities = [];


                // =================================================
                // PROCESS EACH DISTRICT
                // =================================================

                querySnapshot.forEach(
                    (docSnap) => {

                        const districtData =
                            docSnap.data();


                        console.log(
                            "Processing:",
                            docSnap.id
                        );


                        // Keep complete district
                        // for samithi aggregation.

                        allDistricts.push(
                            districtData
                        );

                        districtIds.push(
                            docSnap.id
                        );


                        // =================================================
                        // INDIVIDUAL CENTRES
                        // =================================================

                         if (Array.isArray(districtData.individualCenters)) {
                            districtData.individualCenters.forEach((center) => {
                                allCenters.push(center);
                            });
                        }


                        // =================================================
                        // ACTIVITIES
                        // =================================================

                        if (
                            Array.isArray(
                                districtData.activities
                            )
                        ) {

                            districtData
                                .activities
                                .forEach(
                                    (activity) => {

                                        allActivities.push({

                                            ...activity,

                                            district:
                                                docSnap.id,

                                            photoUrls:
                                                activity.photoUrls ||
                                                activity.images ||
                                                [],

                                        });

                                    }
                                );
                        }

                    }
                );


                // =================================================
                // AGGREGATE GURUS
                // =================================================

                const gurus =
                    aggregateSamithiTable(
                        allDistricts,
                        "gurus"
                    );

                const uniqueGuruStats =
                    deriveUniqueGuruStats(allDistricts);

                const uniqueGuruStatsExcludingKn =
                    deriveUniqueGuruStats(
                        allDistricts.filter(
                            (_, idx) =>
                                String(districtIds[idx] || "")
                                    .trim()
                                    .toLowerCase() !== "kanchipuram north"
                        )
                    );

                const hasKanchipuramNorth =
                    districtIds.some(
                        (id) =>
                            String(id || "")
                                .trim()
                                .toLowerCase() === "kanchipuram north"
                    );


                // =================================================
                // AGGREGATE STUDENTS
                // =================================================

                const students =
                    aggregateSamithiTable(
                        allDistricts,
                        "students"
                    );


                // =================================================
                // AGGREGATE VALUE ADDITIONS
                // =================================================

                const values =
                    aggregateValues(
                        allDistricts
                    );


                // =================================================
                // CENTRE TABLE
                // =================================================

                const centreTable =
                    buildCentreTableFromList(
                        allCenters
                    );


                // =================================================
                // SET STATE
                // =================================================

                setStatsCentres(
                    Object.entries(
                        centreTable
                    )
                );


                setStatsGurus(
                    Object.entries(uniqueGuruStats.table)
                );


                setStatsStudents(
                    Object.entries(
                        students
                    )
                );


                setStatsValueAdditions(
                    Object.entries(
                        values
                    )
                );


                setActivities(
                    allActivities
                );

                setTotalCentres(allCenters.length);

                setTotalGurusOverride(
                    hasKanchipuramNorth
                        ? uniqueGuruStatsExcludingKn.total + 184
                        : uniqueGuruStats.total
                );


                // =================================================
                // DEBUG
                // =================================================

                console.log(
                    "=============================="
                );

                console.log(
                    "DISTRICTS:",
                    querySnapshot.size
                );

                console.log(
                    "INDIVIDUAL CENTRES:",
                    allCenters.length
                );

                console.log(
                    "CENTRE TABLE:",
                    centreTable
                );

                console.log(
                    "GURUS:",
                    gurus
                );

                console.log(
                    "STUDENTS:",
                    students
                );

                console.log(
                    "VALUES:",
                    values
                );

                console.log(
                    "ACTIVITIES:",
                    allActivities.length
                );

                console.log(
                    "=============================="
                );

            }
            catch (err) {

                console.error(
                    "Dashboard fetch error:",
                    err
                );

                alert(
                    err.message
                );

            }
            finally {

                setLoading(false);

            }

        }


        fetchData();

    }, []);


    // ============================================================
    // SUM TABLE
    // ============================================================

    const sumTable = (rows) => {

        return rows.reduce(
            (total, [, data]) => {

                return (
                    total +
                    GROUPS.reduce(
                        (groupTotal, group) => {

                            return (
                                groupTotal +
                                Number(
                                    data?.[group] || 0
                                )
                            );

                        },
                        0
                    )
                );

            },
            0
        );
    };


    // ============================================================
    // KPI TOTALS
    // ============================================================



    const totalGurus =
        totalGurusOverride !== null
            ? totalGurusOverride
            : sumTable(
                statsGurus
            );


    const totalStudents =
        sumTable(
            statsStudents
        );


    // ============================================================
    // COMBINED GROUP DATA
    // ============================================================

    const buildCombined = (rows) => {

        const combined = {

            "Group I": 0,

            "Group II": 0,

            "Group III": 0,

            "Pre-Sevadal or IV": 0,

        };


        rows.forEach(
            ([, data]) => {

                GROUPS.forEach(
                    (group) => {

                        combined[group] +=
                            Number(
                                data?.[group] || 0
                            );

                    }
                );

            }
        );


        return combined;
    };


    const combinedCentres =
        buildCombined(
            statsCentres
        );


    const combinedGurus =
        buildCombined(
            statsGurus
        );


    const combinedStudents =
        buildCombined(
            statsStudents
        );


    // ============================================================
    // GENDER SPLIT
    // ============================================================

    const leafStudents = {

        boys: 0,

        girls: 0,

    };


    statsStudents.forEach(
        ([category, data]) => {

            const total =
                GROUPS.reduce(
                    (sum, group) => {

                        return (
                            sum +
                            Number(
                                data?.[group] || 0
                            )
                        );

                    },
                    0
                );


            const lowerCategory =
                String(
                    category || ""
                ).toLowerCase();


            if (
                lowerCategory.startsWith(
                    "boys"
                )
            ) {

                leafStudents.boys +=
                    total;

            }
            else if (
                lowerCategory.startsWith(
                    "girls"
                )
            ) {

                leafStudents.girls +=
                    total;

            }

        }
    );


    // ============================================================
    // ACTIVITIES
    // ============================================================

    const allActivities =
        activities.map(
            (activity) => ({

                ...activity,

                district:
                    activity.district ||
                    "All Districts",

                dateRange:
                    activity.date
                        ? new Date(
                              activity.date
                          ).toLocaleDateString(
                              "en-IN",
                              {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                              }
                          )
                        : (
                            activity.dateRange ||
                            ""
                        ),

            })
        );


    // ============================================================
    // CATEGORIES
    // ============================================================

    const categories = [

        "all",

        ...Array.from(
            new Set(
                allActivities
                    .map(
                        (activity) =>
                            activity.category
                    )
                    .filter(Boolean)
            )
        ),

    ];


    // ============================================================
    // FILTERED ACTIVITIES
    // ============================================================

    const filteredActivities =
        categoryFilter === "all"
            ? allActivities
            : allActivities.filter(
                  (activity) =>
                      activity.category ===
                      categoryFilter
              );


    // ============================================================
    // LOGOUT
    // ============================================================

    async function handleLogout() {

        try {

            await signOut(
                auth
            );

            router.push("/");

        }
        catch (error) {

            alert(
                error.message
            );

        }

    }


    // ============================================================
    // RENDER
    // ============================================================

    return (
        <>

            <div className="w-full font-sans">


                {/* ==================================================
                    HEADER
                ================================================== */}

                <div className="
                    flex
                    flex-col
                    p-4
                    md:p-0
                    ml-0
                    mr-0
                    md:ml-10
                    md:mr-10
                    md:flex-row
                    justify-between
                    items-start
                    lg:items-center
                    gap-6
                    pb-6
                    border-b
                    border-slate-100
                ">

                    <div className="
                        space-y-1.5
                        flex
                        flex-col
                        items-center
                        md:items-start
                        text-center
                        md:text-left
                        mx-auto
                        md:mx-0
                    ">

                        <h1 className="
                            text-2xl
                            md:text-3xl
                            text-slate-800
                            font-medium
                            leading-tight
                        ">
                            Sri Sathya Sai Balvikas
                        </h1>


                        <div className="
                            flex
                            flex-wrap
                            items-center
                            gap-x-3
                            gap-y-1
                            text-slate-400
                            text-sm
                            font-medium
                        ">

                            <span className="
                                mx-auto
                                flex
                                justify-center
                                text-blue-600
                                bg-blue-50
                                px-2.5
                                py-0.5
                                rounded-full
                                font-semibold
                            ">
                                Tamil Nadu South
                            </span>


                            <span className="
                                mx-auto
                                flex
                                justify-center
                            ">
                                {result} Dashboard
                            </span>

                        </div>

                    </div>


                    <div className="
                        flex
                        flex-row
                        gap-x-4
                        justify-center
                        mx-auto
                        md:mx-0
                    ">

                        <button
                            onClick={() =>
                                router.push(
                                    "/district"
                                )
                            }
                            className="
                                font-semibold
                                text-violet-700
                                bg-violet-100
                                p-1
                                md:p-2
                                cursor-pointer
                                hover:bg-violet-200
                                hover:scale-105
                                rounded-xl
                                transition
                                duration-300
                                ease-in-out
                            "
                        >
                            District-wise Statistics
                        </button>


                        <button
                            onClick={() =>
                                router.push(
                                    "/manage"
                                )
                            }
                            className="
                                font-semibold
                                text-yellow-700
                                bg-yellow-100
                                p-1
                                md:p-2
                                cursor-pointer
                                hover:bg-yellow-200
                                hover:scale-105
                                rounded-xl
                                transition
                                duration-300
                                ease-in-out
                            "
                        >
                            Manage Statistics
                        </button>


                        <button
                            onClick={
                                handleLogout
                            }
                            className="
                                font-semibold
                                text-red-700
                                bg-red-100
                                p-1
                                md:p-2
                                cursor-pointer
                                hover:bg-red-200
                                hover:scale-105
                                rounded-xl
                                transition
                                duration-300
                                ease-in-out
                            "
                        >
                            Logout
                        </button>

                    </div>

                </div>


                {/* ==================================================
                    DASHBOARD
                ================================================== */}

                <div className="
                    m-4
                    md:m-8
                    bg-gray-50
                    shadow-xl
                    shadow-gray-200
                    p-4
                    md:p-6
                    rounded-xl
                ">


                    <h1 className="
                        text-2xl
                        font-bold
                        text-center
                        mb-8
                    ">
                        Tamil Nadu South Annual Report Dashboard
                    </h1>


                    {/* LOADING */}

                    {loading && (

                        <p className="
                            text-center
                            text-sm
                            text-slate-400
                            mb-6
                        ">
                            Loading all district data...
                        </p>

                    )}


                    {/* ==================================================
                        KPI CARDS
                    ================================================== */}

                    <div className="
                        grid
                        grid-cols-1
                        sm:grid-cols-2
                        xl:grid-cols-4
                        gap-6
                        mb-10
                    ">

                        <KpiCard
                            title="Total Centres"
                            value={totalCentres}
                            icon={Building2}
                            colorClass="blue"
                        />


                        <KpiCard
                            title="Total Gurus"
                            value={totalGurus}
                            icon={Users}
                            colorClass="teal"
                        />


                        <KpiCard
                            title="Total Students"
                            value={totalStudents}
                            icon={GraduationCap}
                            colorClass="amber"
                        />


                        <KpiCard
                            title="Activities Logged"
                            value={
                                activities.length
                            }
                            icon={Sparkles}
                            colorClass="indigo"
                            trend="All documented"
                        />

                    </div>


                    {/* ==================================================
                        CHARTS
                    ================================================== */}

                    <div className="
                        grid
                        grid-cols-1
                        xl:grid-cols-3
                        gap-6
                        items-stretch
                    ">


                        {/* GROUP CHART */}

                        <div className="
                            bg-white
                            rounded-2xl
                            border
                            border-slate-100
                            p-6
                            xl:col-span-2
                            shadow-sm
                        ">

                            <h3 className="
                                text-base
                                font-semibold
                                text-slate-700
                            ">
                                Group-Wise Distribution
                            </h3>


                            <p className="
                                text-xs
                                text-slate-400
                                mb-4
                            ">
                                Centres, Gurus and Students across Group I–IV
                            </p>


                            <GroupBarChart
                                centres={
                                    combinedCentres
                                }
                                gurus={
                                    combinedGurus
                                }
                                students={
                                    combinedStudents
                                }
                            />

                        </div>


                        {/* GENDER */}

                        <div className="
                            bg-white
                            rounded-2xl
                            border
                            border-slate-100
                            p-6
                            shadow-sm
                        ">

                            <h3 className="
                                text-base
                                font-semibold
                                text-slate-700
                            ">
                                Gender Split
                            </h3>


                            <p className="
                                text-xs
                                text-slate-400
                                mb-4
                            ">
                                Boys vs Girls across all groups
                            </p>


                            <GenderDonutChart
                                students={
                                    leafStudents
                                }
                                activeGroup={
                                    selectedGroup
                                }
                            />

                        </div>

                    </div>


                    {/* ==================================================
                        CENTRE TABLE
                    ================================================== */}

                    <div className="
                        bg-white
                        rounded-2xl
                        mt-10
                        border
                        border-slate-100
                        p-6
                        space-y-4
                        shadow-sm
                    ">

                        <div>

                            <h3 className="
                                text-base
                                font-semibold
                                text-slate-700
                            ">
                                Balvikas Centres Breakdown
                            </h3>


                            <p className="
                                text-xs
                                text-slate-400
                            ">
                                School, Urban Domestic and Rural Domestic counts by Group across all districts
                            </p>

                        </div>


                        <CentreTypeTable
                            centres={
                                statsCentres
                            }
                        />

                    </div>


                    {/* ==================================================
                        VALUE ADDITIONS
                    ================================================== */}

                    {statsValueAdditions.length > 0 && (

                        <div className="mt-10">

                            <div className="mb-6">

                                <h3 className="
                                    text-xl
                                    font-semibold
                                    text-slate-800
                                ">
                                    Value Additions & Initiatives
                                </h3>


                                <p className="
                                    text-sm
                                    text-slate-500
                                ">
                                    District level value additions and special initiatives
                                </p>

                            </div>


                            <div className="
                                grid
                                grid-cols-1
                                md:grid-cols-2
                                xl:grid-cols-3
                                gap-6
                            ">

                                {statsValueAdditions.map(
                                    ([title, values]) => {

                                        const g1 =
                                            Number(
                                                values[
                                                    "G1 / Male / Boys"
                                                ] || 0
                                            );


                                        const g2 =
                                            Number(
                                                values[
                                                    "G2 / Female / Girls"
                                                ] || 0
                                            );


                                        const g3 =
                                            Number(
                                                values[
                                                    "Group III"
                                                ] || 0
                                            );


                                        const total =
                                            g1 +
                                            g2 +
                                            g3;


                                        return (

                                            <div
                                                key={title}
                                                className="
                                                    bg-white
                                                    rounded-2xl
                                                    border
                                                    border-slate-100
                                                    shadow-sm
                                                    p-6
                                                "
                                            >

                                                <h4 className="
                                                    text-lg
                                                    font-semibold
                                                    text-slate-800
                                                    mb-5
                                                ">
                                                    {title}
                                                </h4>


                                                <div className="
                                                    space-y-3
                                                    text-sm
                                                ">

                                                    <div className="
                                                        flex
                                                        justify-between
                                                    ">

                                                        <span className="
                                                            text-slate-500
                                                        ">
                                                            Group I
                                                        </span>

                                                        <span className="
                                                            font-semibold
                                                        ">
                                                            {g1}
                                                        </span>

                                                    </div>


                                                    <div className="
                                                        flex
                                                        justify-between
                                                    ">

                                                        <span className="
                                                            text-slate-500
                                                        ">
                                                            Group II
                                                        </span>

                                                        <span className="
                                                            font-semibold
                                                        ">
                                                            {g2}
                                                        </span>

                                                    </div>


                                                    <div className="
                                                        flex
                                                        justify-between
                                                    ">

                                                        <span className="
                                                            text-slate-500
                                                        ">
                                                            Group III
                                                        </span>

                                                        <span className="
                                                            font-semibold
                                                        ">
                                                            {g3}
                                                        </span>

                                                    </div>


                                                    <hr className="my-2" />


                                                    <div className="
                                                        flex
                                                        justify-between
                                                        text-base
                                                    ">

                                                        <span className="
                                                            font-semibold
                                                        ">
                                                            Total
                                                        </span>

                                                        <span className="
                                                            text-blue-600
                                                            font-bold
                                                        ">
                                                            {total}
                                                        </span>

                                                    </div>


                                                    {values["Notes"] && (

                                                        <div className="
                                                            mt-4
                                                            rounded-lg
                                                            bg-slate-50
                                                            p-3
                                                        ">

                                                            <p className="
                                                                text-xs
                                                                text-slate-400
                                                                mb-1
                                                            ">
                                                                Notes
                                                            </p>


                                                            <p className="
                                                                text-sm
                                                                text-slate-700
                                                                whitespace-pre-line
                                                            ">
                                                                {
                                                                    values[
                                                                        "Notes"
                                                                    ]
                                                                }
                                                            </p>

                                                        </div>

                                                    )}

                                                </div>

                                            </div>

                                        );

                                    }
                                )}

                            </div>

                        </div>

                    )}


                    {/* ==================================================
                        ACTIVITIES
                    ================================================== */}

                    <div className="
                        space-y-6
                        pt-10
                    ">

                        <div className="
                            flex
                            flex-col
                            sm:flex-row
                            sm:items-end
                            sm:justify-between
                            gap-4
                        ">

                            <div>

                                <h3 className="
                                    text-base
                                    font-semibold
                                    text-slate-700
                                ">
                                    Activities Gallery
                                </h3>


                                <p className="
                                    text-xs
                                    text-slate-400
                                    font-medium
                                ">
                                    Visits, camps, festivals and seva works across all districts
                                </p>

                            </div>


                            {categories.length > 1 && (

                                <div className="
                                    flex
                                    flex-wrap
                                    gap-2
                                ">

                                    {categories.map(
                                        (cat) => (

                                            <button
                                                key={cat}
                                                onClick={() =>
                                                    setCategoryFilter(
                                                        cat
                                                    )
                                                }
                                                className={`
                                                    px-3
                                                    py-1.5
                                                    rounded-full
                                                    text-xs
                                                    font-semibold
                                                    border
                                                    transition-colors
                                                    cursor-pointer
                                                    ${
                                                        categoryFilter ===
                                                        cat
                                                            ? "bg-blue-600 text-white border-blue-600"
                                                            : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                                                    }
                                                `}
                                            >

                                                {
                                                    cat === "all"
                                                        ? "All"
                                                        : cat
                                                }

                                            </button>

                                        )
                                    )}

                                </div>

                            )}

                        </div>


                        {filteredActivities.length > 0 ? (

                            <div className="
                                grid
                                grid-cols-1
                                sm:grid-cols-2
                                md:grid-cols-3
                                lg:grid-cols-4
                                gap-6
                            ">

                                {filteredActivities.map(
                                    (activity, index) => (

                                        <ActivityCard
                                            key={
                                                activity.id ||
                                                `${activity.district}-${index}`
                                            }
                                            activity={
                                                activity
                                            }
                                            onClick={() =>
                                                setActiveActivity(
                                                    activity
                                                )
                                            }
                                        />

                                    )
                                )}

                            </div>

                        ) : (

                            <div className="
                                bg-white
                                rounded-2xl
                                border
                                border-slate-100
                                py-16
                                text-center
                                text-slate-400
                                text-sm
                            ">

                                {allActivities.length === 0
                                    ? "No activities found. Add activities from the district statistics page."
                                    : "No activities match the selected filter."}

                            </div>

                        )}

                    </div>

                </div>

            </div>


            {/* ==================================================
                ACTIVITY MODAL
            ================================================== */}

            {activeActivity && (

                <ActivityModal
                    activity={
                        activeActivity
                    }
                    onClose={() =>
                        setActiveActivity(
                            null
                        )
                    }
                />

            )}

        </>
    );
}
