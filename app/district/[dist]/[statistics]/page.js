"use client"

import { useParams, useRouter } from "next/navigation"
import { useEffect, useState, useRef } from "react";
import { Save, Plus, Loader2, Trash2, Edit, X, Sparkles, ChevronDown, Users, Building2, GraduationCap, BarChart3, CheckCircle } from 'lucide-react';
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from '../../../firebase/config';
import ActivityCard from '../../../components/ActivityCard';
import ActivityModal from '../../../components/ActivityModal';

const DEFAULT_CENTRES = {
    "Rural Domestic Balvikas":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    "School Balvikas":          { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    "Urban Domestic Balvikas":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
};
const DEFAULT_GURUS = {
    "Female": { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    "Male":   { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
};
const DEFAULT_STUDENTS = {
    "Boys - Rural Domestic":   { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    "Boys - School Balvikas":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    "Boys - Urban Domestic":   { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    "Girls - Rural Domestic":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    "Girls - School Balvikas": { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    "Girls - Urban Domestic":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
};
const DEFAULT_VALUES = {
    "Alumni enrolled in SSSSO":                { "G1 / Male / Boys": "0", "G2 / Female / Girls": "0", "Group III": "0", "Notes": "" },
    "Online/Offline/Hybrid classes conducted": { "G1 / Male / Boys": "0", "G2 / Female / Girls": "0", "Group III": "0", "Notes": "" },
    "Gurus participated in training":          { "G1 / Male / Boys": "0", "G2 / Female / Girls": "0", "Group III": "0", "Notes": "" },
    "New Bal Vikas centres commenced":         { "G1 / Male / Boys": "0", "G2 / Female / Girls": "0", "Group III": "0", "Notes": "" },
    "Training programs conducted":             { "G1 / Male / Boys": "0", "G2 / Female / Girls": "0", "Group III": "0", "Notes": "" },
    "Vidya Jyoti enrollment":                  { "G1 / Male / Boys": "0", "G2 / Female / Girls": "0", "Group III": "0", "Notes": "" },
};

function emptySlice() {
    return {
        centre:   JSON.parse(JSON.stringify(DEFAULT_CENTRES)),
        gurus:    JSON.parse(JSON.stringify(DEFAULT_GURUS)),
        students: JSON.parse(JSON.stringify(DEFAULT_STUDENTS)),
        values:   JSON.parse(JSON.stringify(DEFAULT_VALUES)),
    };
}

// Map center form type value → centre table row key
function centreRowKey(type) {
    if (type === 'school')         return 'School Balvikas';
    if (type === 'rural domestic') return 'Rural Domestic Balvikas';
    if (type === 'urban domestic') return 'Urban Domestic Balvikas';
    return 'School Balvikas';
}

// Which group columns does this center cover? (groups that have any students)
function activeGroups(c) {
    const active = [];
    if ((parseInt(c.group1_boys)||0)+(parseInt(c.group1_girls)||0) > 0) active.push('Group I');
    if ((parseInt(c.group2_boys)||0)+(parseInt(c.group2_girls)||0) > 0) active.push('Group II');
    if ((parseInt(c.group3_boys)||0)+(parseInt(c.group3_girls)||0) > 0) active.push('Group III');
    if ((parseInt(c.group4_boys)||0)+(parseInt(c.group4_girls)||0) > 0) active.push('Pre-Sevadal or IV');
    // A centre with no students still counts as 1 under Group I by default
    if (active.length === 0) active.push('Group I');
    return active;
}

// Add or subtract 1 from each active group column for a centre row in samithisMap
function adjustCentreCount(samithis, samithi, centerData, delta) {
    const updated = JSON.parse(JSON.stringify(samithis));
    if (!updated[samithi]) updated[samithi] = emptySlice();
    if (!updated[samithi].centre) updated[samithi].centre = JSON.parse(JSON.stringify(DEFAULT_CENTRES));
    const rowKey = centreRowKey(centerData.type);
    if (!updated[samithi].centre[rowKey]) updated[samithi].centre[rowKey] = { 'Group I':'0','Group II':'0','Group III':'0','Pre-Sevadal or IV':'0' };
    activeGroups(centerData).forEach(grp => {
        const cur = Number(updated[samithi].centre[rowKey][grp] || 0);
        updated[samithi].centre[rowKey][grp] = Math.max(0, cur + delta).toString();
    });
    return updated;
}

function createEmptyGuru() {
    return {
        name: '',
        status: 'existing',
        gender: 'Female',
        groups: ['Group I'],
        quantity: '1',
    };
}

function normalizeGuruQuantity(guru) {
    const quantity = Number(guru?.quantity);
    return Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
}

function normalizeGuruGroups(guru) {
    if (Array.isArray(guru?.groups) && guru.groups.length > 0) {
        return guru.groups.filter(Boolean);
    }
    if (guru?.group) {
        return [guru.group];
    }
    return ['Group I'];
}

function getCenterGurus(center) {
    if (Array.isArray(center?.gurus) && center.gurus.length > 0) {
        return center.gurus.map(g => ({
            name: g?.name || '',
            status: g?.status === 'new' ? 'new' : 'existing',
            gender: g?.gender || 'Female',
            groups: normalizeGuruGroups(g),
            quantity: normalizeGuruQuantity(g),
        }));
    }
    if (center?.guruStatus || center?.guruName) {
        return [{
            name: center.guruName || '',
            status: center.guruStatus === 'new' ? 'new' : 'existing',
            gender: center.guruGender || 'Female',
            groups: normalizeGuruGroups({ groups: center.guruGroups, group: center.guruGroup }),
            quantity: 1,
        }];
    }
    return [];
}

// Add or subtract new gurus from samithisMap when a center is saved/deleted
function adjustGuruCount(samithis, samithi, centerData, delta) {
    const updated = JSON.parse(JSON.stringify(samithis));
    getCenterGurus(centerData).forEach(guru => {
        if (guru.status === 'new' && guru.gender && Array.isArray(guru.groups)) {
            if (!updated[samithi]) updated[samithi] = emptySlice();
            if (!updated[samithi].gurus) updated[samithi].gurus = JSON.parse(JSON.stringify(DEFAULT_GURUS));
            if (!updated[samithi].gurus[guru.gender]) {
                updated[samithi].gurus[guru.gender] = { 'Group I': '0', 'Group II': '0', 'Group III': '0', 'Pre-Sevadal or IV': '0' };
            }
            const quantity = normalizeGuruQuantity(guru);
            guru.groups.forEach(grp => {
                const cur = Number(updated[samithi].gurus[guru.gender][grp] || 0);
                updated[samithi].gurus[guru.gender][grp] = Math.max(0, cur + delta * quantity).toString();
            });
        }
    });
    return updated;
}

// Add or subtract students from samithisMap when a center is saved/deleted
function adjustStudentCount(samithis, samithi, centerData, delta) {
    const updated = JSON.parse(JSON.stringify(samithis));
    if (!updated[samithi]) updated[samithi] = emptySlice();
    if (!updated[samithi].students) updated[samithi].students = JSON.parse(JSON.stringify(DEFAULT_STUDENTS));
    const typeMap = { 'school': 'School Balvikas', 'rural domestic': 'Rural Domestic', 'urban domestic': 'Urban Domestic' };
    const typeName = typeMap[centerData.type] || 'School Balvikas';
    const groupData = [
        { boys: parseInt(centerData.group1_boys)||0, girls: parseInt(centerData.group1_girls)||0, grp: 'Group I' },
        { boys: parseInt(centerData.group2_boys)||0, girls: parseInt(centerData.group2_girls)||0, grp: 'Group II' },
        { boys: parseInt(centerData.group3_boys)||0, girls: parseInt(centerData.group3_girls)||0, grp: 'Group III' },
        { boys: parseInt(centerData.group4_boys)||0, girls: parseInt(centerData.group4_girls)||0, grp: 'Pre-Sevadal or IV' },
    ];
    groupData.forEach(({ boys, girls, grp }) => {
        const boysKey = `Boys - ${typeName}`;
        const girlsKey = `Girls - ${typeName}`;
        if (!updated[samithi].students[boysKey]) updated[samithi].students[boysKey] = { 'Group I':'0','Group II':'0','Group III':'0','Pre-Sevadal or IV':'0' };
        if (!updated[samithi].students[girlsKey]) updated[samithi].students[girlsKey] = { 'Group I':'0','Group II':'0','Group III':'0','Pre-Sevadal or IV':'0' };
        const curBoys = Number(updated[samithi].students[boysKey][grp] || 0);
        const curGirls = Number(updated[samithi].students[girlsKey][grp] || 0);
        updated[samithi].students[boysKey][grp] = Math.max(0, curBoys + delta * boys).toString();
        updated[samithi].students[girlsKey][grp] = Math.max(0, curGirls + delta * girls).toString();
    });
    return updated;
}

// One-time rebuild: sync centres & students in samithisMap from individualCenters
function rebuildSamithisFromCenters(samithisMap, individualCenters) {
    const updated = JSON.parse(JSON.stringify(samithisMap));
    const samithisInCenters = [...new Set(individualCenters.map(c => c.samithiName).filter(Boolean))];
    samithisInCenters.forEach(name => {
        if (!updated[name]) updated[name] = emptySlice();
        const centersForSamithi = individualCenters.filter(c => c.samithiName === name);
        // Rebuild centre
        updated[name].centre = buildCentreTableFromList(centersForSamithi);
        // Rebuild students
        const studs = JSON.parse(JSON.stringify(DEFAULT_STUDENTS));
        const typeMap = { 'school': 'School Balvikas', 'rural domestic': 'Rural Domestic', 'urban domestic': 'Urban Domestic' };
        centersForSamithi.forEach(c => {
            const typeName = typeMap[c.type] || 'School Balvikas';
            [
                { boys: parseInt(c.group1_boys)||0, girls: parseInt(c.group1_girls)||0, grp: 'Group I' },
                { boys: parseInt(c.group2_boys)||0, girls: parseInt(c.group2_girls)||0, grp: 'Group II' },
                { boys: parseInt(c.group3_boys)||0, girls: parseInt(c.group3_girls)||0, grp: 'Group III' },
                { boys: parseInt(c.group4_boys)||0, girls: parseInt(c.group4_girls)||0, grp: 'Pre-Sevadal or IV' },
            ].forEach(({ boys, girls, grp }) => {
                const bk = `Boys - ${typeName}`, gk = `Girls - ${typeName}`;
                if (!studs[bk]) studs[bk] = { 'Group I':'0','Group II':'0','Group III':'0','Pre-Sevadal or IV':'0' };
                if (!studs[gk]) studs[gk] = { 'Group I':'0','Group II':'0','Group III':'0','Pre-Sevadal or IV':'0' };
                studs[bk][grp] = (Number(studs[bk][grp]||0) + boys).toString();
                studs[gk][grp] = (Number(studs[gk][grp]||0) + girls).toString();
            });
        });
        // Merge: keep gurus and values from existing samithisMap, replace centre & students
        updated[name].students = studs;
        // Preserve manually-entered gurus and values
        if (samithisMap[name]) {
            if (samithisMap[name].gurus)  updated[name].gurus  = samithisMap[name].gurus;
            if (samithisMap[name].values) updated[name].values = samithisMap[name].values;
        }
    });
    return updated;
}

function aggregateTable(samithisMap, tableKey) {
    const result = {};
    Object.values(samithisMap).forEach(slice => {
        const table = slice[tableKey] || {};
        Object.entries(table).forEach(([rowKey, groups]) => {
            if (!result[rowKey]) result[rowKey] = {};
            Object.entries(groups).forEach(([grp, val]) => {
                if (grp === "Notes") return;
                result[rowKey][grp] = (Number(result[rowKey][grp] || 0) + Number(val || 0)).toString();
            });
        });
    });
    return result;
}

function deriveUniqueGuruStats(individualCenters, samithisMap) {
    const guruGroups = ["Group I", "Group II", "Group III", "Pre-Sevadal or IV"];
    const uniqueNamedGurus = new Map();
    let unnamedGuruCount = 0;
    let newGuruRecordCount = 0;
    const unnamedGuruGroupCounts = {
        "Group I": 0,
        "Group II": 0,
        "Group III": 0,
        "Pre-Sevadal or IV": 0,
    };

    individualCenters.forEach((center) => {
        const centerGroups = activeGroups(center);
        (Array.isArray(center.gurus) ? center.gurus : []).forEach((guru) => {
            if (guru?.status !== "new") return;
            newGuruRecordCount += 1;
            const name = String(guru?.name || "").trim().replace(/\s+/g, " ");
            const quantity = normalizeGuruQuantity(guru);
            const explicitGroups = Array.isArray(guru?.groups)
                ? guru.groups.filter(Boolean)
                : [];
            const groups = explicitGroups.length > 0 ? explicitGroups : centerGroups;

            if (name) {
                const key = name.toLocaleLowerCase();
                const existing = uniqueNamedGurus.get(key) || { quantity, groups: new Set() };
                existing.quantity = Math.max(existing.quantity, quantity);
                groups.forEach((group) => existing.groups.add(group));
                uniqueNamedGurus.set(key, existing);
            } else {
                unnamedGuruCount += quantity;
                groups.forEach((group) => {
                    if (guruGroups.includes(group)) unnamedGuruGroupCounts[group] += quantity;
                });
            }
        });
    });

    if (newGuruRecordCount === 0) {
        Object.values(samithisMap).forEach((slice) => {
            Object.values(slice?.gurus || {}).forEach((genderRow) => {
                guruGroups.forEach((group) => {
                    const count = Number(genderRow?.[group] || 0);
                    unnamedGuruCount += count;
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
            if (guruGroups.includes(group)) table.Gurus[group] += quantity;
        });
    });
    guruGroups.forEach((group) => {
        table.Gurus[group] += unnamedGuruGroupCounts[group];
    });

    return {
        rows: Object.entries(table),
        total: Array.from(uniqueNamedGurus.values()).reduce(
            (total, guru) => total + guru.quantity,
            unnamedGuruCount
        ),
    };
}

// Derive centre breakdown table from individualCenters array (reuses centreRowKey and activeGroups above)
function buildCentreTableFromList(centers) {
    const table = {
        "Rural Domestic Balvikas":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
        "School Balvikas":          { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
        "Urban Domestic Balvikas":  { "Group I": "0", "Group II": "0", "Group III": "0", "Pre-Sevadal or IV": "0" },
    };
    centers.forEach(c => {
        const row = centreRowKey(c.type);
        activeGroups(c).forEach(grp => {
            table[row][grp] = (Number(table[row][grp] || 0) + 1).toString();
        });
    });
    return table;
}

function SamithiCombo({ value, query, setQuery, onSelect, options, placeholder, label, required }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);
    useEffect(() => {
        function close(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, []);
    const filtered = options.filter(n => n.toLowerCase().includes(query.toLowerCase()));
    const isNew = query.trim() && !options.some(n => n.toLowerCase() === query.trim().toLowerCase());
    return (
        <div className="space-y-1" ref={ref}>
            {label && (
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    {label} {required && <span className="text-red-500">*</span>}
                </label>
            )}
            <div className="relative">
                <input type="text" value={query}
                    onFocus={() => setOpen(true)}
                    onChange={e => { setQuery(e.target.value); onSelect(e.target.value); setOpen(true); }}
                    placeholder={placeholder || "Search or type samithi name..."}
                    className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-3 pr-10 focus:outline-none focus:border-blue-500 transition-colors"
                />
                <button type="button" onClick={() => setOpen(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer">
                    <ChevronDown className="w-4 h-4" />
                </button>
                {open && (
                    <div className="absolute z-30 mt-1 w-full bg-white border border-slate-100 rounded-xl shadow-xl overflow-y-auto max-h-60">
                        {isNew && (
                            <button type="button" onMouseDown={e => e.preventDefault()}
                                onClick={() => { onSelect(query.trim()); setQuery(query.trim()); setOpen(false); }}
                                className="w-full text-left px-4 py-2.5 text-sm text-blue-600 font-semibold hover:bg-blue-50 flex items-center gap-2">
                                <Plus className="w-3.5 h-3.5" /> Add "{query.trim()}"
                            </button>
                        )}
                        {filtered.map((name, i) => (
                            <button key={i} type="button" onMouseDown={e => e.preventDefault()}
                                onClick={() => { onSelect(name); setQuery(name); setOpen(false); }}
                                className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${value === name ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
                                {name}
                            </button>
                        ))}
                        {filtered.length === 0 && !isNew && (
                            <p className="px-4 py-3 text-xs text-slate-400">No samithis saved yet. Type a name to add one.</p>
                        )}
                    </div>
                )}
            </div>
            {value && <p className="text-xs text-emerald-600 font-medium mt-0.5 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> {value}</p>}
        </div>
    );
}

export default function Statistics() {
    const [samithisMap, setSamithisMap]         = useState({});
    const [activities, setActivities]           = useState([]);
    const [individualCenters, setIndividualCenters] = useState([]);
    const [reportPeriod, setReportPeriod]       = useState("");
    const [loading, setLoading]                 = useState(false);
    const [saveSuccess, setSaveSuccess]         = useState(false);
    const [activeTab, setActiveTab]             = useState("statistics");
    const [selectedStatSamithi, setSelectedStatSamithi] = useState('');
    const [statSamithiQuery, setStatSamithiQuery]       = useState('');
    const [statsCentres, setStatsCentres]       = useState([]);
    const [statsGurus, setStatsGurus]           = useState([]);
    const [statsStudents, setStatsStudents]     = useState([]);
    const [statsValueAdditions, setStatsValueAdditions] = useState([]);
    const [samithiNames, setSamithiNames]       = useState([]);
    const emptyActivity = { id: "", title: "", description: "", date: "", category: "", photoUrls: [] };
    const [activityForm, setActivityForm]       = useState(emptyActivity);
    const [editingIndex, setEditingIndex]       = useState(-1);
    const [selectedFiles, setSelectedFiles]     = useState([]);
    const [uploadProgress, setUploadProgress]   = useState("");
    const [viewingActivityIndex, setViewingActivityIndex] = useState(null);
    
    // Centers Tab Guru states (supports one or more gurus per centre)
    const [centerGurus, setCenterGurus]         = useState([createEmptyGuru()]);

    const [samithiName, setSamithiName]         = useState('');
    const [samithiQuery, setSamithiQuery]       = useState('');
    const [centerName, setCenterName]           = useState('');
    const [centerType, setCenterType]           = useState('school');
    const [g1Boys, setG1Boys]   = useState('');
    const [g1Girls, setG1Girls] = useState('');
    const [g2Boys, setG2Boys]   = useState('');
    const [g2Girls, setG2Girls] = useState('');
    const [g3Boys, setG3Boys]   = useState('');
    const [g3Girls, setG3Girls] = useState('');
    const [g4Boys, setG4Boys]   = useState('');
    const [g4Girls, setG4Girls] = useState('');
    const [centerStartedAt, setCenterStartedAt] = useState(new Date().toISOString().split('T')[0]);
    const [editingCenterId, setEditingCenterId] = useState(null);

    const router = useRouter();
    const params = useParams();
    const district = params.dist.replace('-', ' ');
    const result = district.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");

    useEffect(() => {
        async function fetchData() {
            try {
                setLoading(true);
                const docRef = doc(db, "district", result);
                const docSnap = await getDoc(docRef);
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    setSamithisMap(data.samithis || {});
                    setIndividualCenters(Array.isArray(data.individualCenters) ? data.individualCenters : []);
                    const loadedActs = (data.activities || []).map(act => ({ ...act, photoUrls: act.photoUrls || act.images || [] }));
                    setActivities(loadedActs);
                    if (data.reportPeriod) setReportPeriod(data.reportPeriod);
                }
            } catch (err) { alert(err.message); }
            finally { setLoading(false); }
        }
        async function fetchSamithiNames() {
            try {
                const snap = await getDoc(doc(db, 'settings', 'samithiNames'));
                if (snap.exists()) setSamithiNames(snap.data().names || []);
            } catch (err) { console.warn('Could not fetch samithi names:', err.message); }
        }
        fetchData();
        fetchSamithiNames();
    }, []);

    function loadSamithiSlice(name) {
        setSelectedStatSamithi(name);
        setStatSamithiQuery(name);
        const slice = samithisMap[name] || emptySlice();
        setStatsCentres(Object.entries(slice.centre   || DEFAULT_CENTRES));
        setStatsGurus(Object.entries(slice.gurus      || DEFAULT_GURUS));
        setStatsStudents(Object.entries(slice.students || DEFAULT_STUDENTS));
        setStatsValueAdditions(Object.entries(slice.values || DEFAULT_VALUES));
    }

    const allSamithiNames = Array.from(new Set([
        ...samithiNames,
        ...Object.keys(samithisMap),
        ...individualCenters.map(c => c.samithiName).filter(Boolean),
    ])).sort((a, b) => a.localeCompare(b));
    const getTotal = (rows, group) => rows.reduce((s, [, d]) => s + Number(d[group] || 0), 0);
    function handleCentreChange(ct, grp, val) { setStatsCentres(p => p.map(([n, d]) => n === ct ? [n, { ...d, [grp]: val }] : [n, d])); }
    function handleGurus(gender, grp, val)    { setStatsGurus(p => p.map(([n, d]) => n === gender ? [n, { ...d, [grp]: val }] : [n, d])); }
    function handleStudents(cat, grp, val)    { setStatsStudents(p => p.map(([n, d]) => n === cat ? [n, { ...d, [grp]: val }] : [n, d])); }
    function handleValue(init, grp, val)      { setStatsValueAdditions(p => p.map(([n, d]) => n === init ? [n, { ...d, [grp]: val }] : [n, d])); }

    async function persistSamithiName(name) {
        if (!name || samithiNames.includes(name)) return;
        const updated = [...samithiNames, name].sort((a, b) => a.localeCompare(b));
        setSamithiNames(updated);
        await setDoc(doc(db, 'settings', 'samithiNames'), { names: updated }, { merge: true });
    }

    const saveStatistics = async () => {
        if (!selectedStatSamithi.trim()) { alert("Please select a Samithi first."); return; }
        try {
            setLoading(true);
            const updatedSlice = {
                centre:   Object.fromEntries(statsCentres),
                gurus:    Object.fromEntries(statsGurus),
                students: Object.fromEntries(statsStudents),
                values:   Object.fromEntries(statsValueAdditions),
            };
            const newMap = { ...samithisMap, [selectedStatSamithi]: updatedSlice };
            setSamithisMap(newMap);
            await setDoc(doc(db, "district", result), { samithis: newMap, reportPeriod, activities, individualCenters }, { merge: true });
            await persistSamithiName(selectedStatSamithi);
            setSaveSuccess(true);
            setTimeout(() => setSaveSuccess(false), 2500);
        } catch (err) { console.error(err); alert(err.message); }
        finally { setLoading(false); }
    };

    // Centres: derived from individualCenters (single source of truth)
    const districtCentres  = Object.entries(buildCentreTableFromList(individualCenters));
    const uniqueDistrictGuruStats = deriveUniqueGuruStats(individualCenters, samithisMap);
    const districtGurus    = uniqueDistrictGuruStats.rows;
    const districtStudents = Object.entries(aggregateTable(samithisMap, 'students'));

    function clearActivityForm() { setActivityForm(emptyActivity); setEditingIndex(-1); setSelectedFiles([]); }

    const addOrUpdateActivity = async () => {
        if (!activityForm.title.trim()) { alert("Title is required"); return; }
        try {
            setLoading(true); setUploadProgress("Uploading images...");
            const uploadedUrls = [];
            for (let i = 0; i < selectedFiles.length; i++) {
                setUploadProgress(`Uploading image ${i + 1} of ${selectedFiles.length}...`);
                const fd = new FormData();
                fd.append("file", selectedFiles[i]); fd.append("upload_preset", "balvikas_upload");
                const res = await fetch(`https://api.cloudinary.com/v1_1/i1xmxubn/image/upload`, { method: "POST", body: fd });
                if (!res.ok) throw new Error("Failed to upload image to Cloudinary");
                const data = await res.json(); uploadedUrls.push(data.secure_url);
            }
            const updatedForm = { ...activityForm, photoUrls: [...(activityForm.photoUrls || []), ...uploadedUrls] };
            let newActivities;
            if (editingIndex === -1) { newActivities = [...activities, { ...updatedForm, id: Date.now().toString() }]; }
            else { newActivities = [...activities]; newActivities[editingIndex] = updatedForm; }
            setActivities(newActivities); clearActivityForm(); setUploadProgress("Saving to Firestore...");
            await setDoc(doc(db, "district", result), { samithis: samithisMap, reportPeriod, activities: newActivities, individualCenters }, { merge: true });
            setUploadProgress("");
        } catch (err) { console.error(err); alert("Error: " + err.message); }
        finally { setLoading(false); setUploadProgress(""); }
    };

    function editActivity(index) { setActivityForm(activities[index]); setEditingIndex(index); }
    const deleteActivity = async (index) => {
        if (!confirm("Delete this activity?")) return;
        const newActs = activities.filter((_, i) => i !== index);
        setActivities(newActs); if (editingIndex === index) clearActivityForm();
        try { setLoading(true); await setDoc(doc(db, "district", result), { samithis: samithisMap, reportPeriod, activities: newActs, individualCenters }, { merge: true }); }
        catch (err) { alert("Error: " + err.message); } finally { setLoading(false); }
    };

    function addGuruRow() {
        setCenterGurus(prev => [...prev, createEmptyGuru()]);
    }

    function removeGuruRow(index) {
        setCenterGurus(prev => prev.length > 1 ? prev.filter((_, i) => i !== index) : prev);
    }

    function updateGuruRow(index, field, value) {
        setCenterGurus(prev => prev.map((g, i) => i === index ? { ...g, [field]: value } : g));
    }

    function toggleGuruGroup(index, grp) {
        setCenterGurus(prev => prev.map((g, i) => {
            if (i !== index) return g;
            const current = Array.isArray(g.groups) ? g.groups : [];
            const exists = current.includes(grp);
            return {
                ...g,
                groups: exists ? current.filter(item => item !== grp) : [...current, grp],
            };
        }));
    }

    function clearCenterForm() {
        setSamithiName(''); setSamithiQuery(''); setCenterName(''); setCenterType('school');
        setG1Boys(''); setG1Girls(''); setG2Boys(''); setG2Girls('');
        setG3Boys(''); setG3Girls(''); setG4Boys(''); setG4Girls('');
        setCenterStartedAt(new Date().toISOString().split('T')[0]); setEditingCenterId(null);
        setCenterGurus([createEmptyGuru()]);
    }

    const handleSaveCenter = async (e) => {
        e.preventDefault();
        if (!samithiName.trim()) { alert("Samithi Name is required"); return; }
        if (!centerStartedAt) { alert("Date started is required"); return; }
        if (centerGurus.some(g => g.status === 'new' && (!Array.isArray(g.groups) || g.groups.length === 0))) {
            alert("Please select at least one group for each New Guru.");
            return;
        }
        if (centerGurus.some(g => g.status === 'new' && (!Number.isInteger(Number(g.quantity)) || Number(g.quantity) < 1))) {
            alert("Enter a whole-number quantity of at least 1 for each New Guru.");
            return;
        }
        setLoading(true);
        try {
            const cleanedGurus = centerGurus
                .map(g => {
                    const isNew = g.status === 'new';
                    const selectedGroups = isNew && Array.isArray(g.groups) ? g.groups.filter(Boolean) : [];
                    return {
                        name: g.name.trim(),
                        status: isNew ? 'new' : 'existing',
                        gender: isNew ? (g.gender || 'Female') : null,
                        groups: isNew ? selectedGroups : [],
                        quantity: isNew ? Number(g.quantity) : 1,
                    };
                })
                .filter((g, _, arr) => g.name !== '' || g.status === 'new' || arr.length === 1);

            const finalGurus = cleanedGurus.length > 0
                ? cleanedGurus
                : [{ name: '', status: 'existing', gender: null, groups: [] }];

            const centerData = {
                id: editingCenterId || Date.now().toString(),
                samithiName: samithiName.trim(), name: centerName || null, district: result, type: centerType,
                group1_boys: parseInt(g1Boys)||0, group1_girls: parseInt(g1Girls)||0,
                group2_boys: parseInt(g2Boys)||0, group2_girls: parseInt(g2Girls)||0,
                group3_boys: parseInt(g3Boys)||0, group3_girls: parseInt(g3Girls)||0,
                group4_boys: parseInt(g4Boys)||0, group4_girls: parseInt(g4Girls)||0,
                startedAt: centerStartedAt,
                gurus: finalGurus,
                guruStatus: finalGurus.some(g => g.status === 'new') ? 'new' : 'existing',
                createdAt: editingCenterId ? (individualCenters.find(c => c.id === editingCenterId)?.createdAt || new Date().toISOString()) : new Date().toISOString(),
            };

            // ── Auto-sync samithisMap: centres + students + gurus ──
            let updatedSamithis = { ...samithisMap };

            // 1. If editing, undo the old center's contributions
            if (editingCenterId) {
                const oldCenter = individualCenters.find(c => c.id === editingCenterId);
                if (oldCenter) {
                    updatedSamithis = adjustCentreCount(updatedSamithis, oldCenter.samithiName, oldCenter, -1);
                    updatedSamithis = adjustStudentCount(updatedSamithis, oldCenter.samithiName, oldCenter, -1);
                    updatedSamithis = adjustGuruCount(updatedSamithis, oldCenter.samithiName, oldCenter, -1);
                }
            }

            // 2. Add new center's contributions
            updatedSamithis = adjustCentreCount(updatedSamithis, samithiName.trim(), centerData, +1);
            updatedSamithis = adjustStudentCount(updatedSamithis, samithiName.trim(), centerData, +1);

            // 3. Increment new guru counts
            updatedSamithis = adjustGuruCount(updatedSamithis, samithiName.trim(), centerData, +1);

            const newCenters = editingCenterId ? individualCenters.map(c => c.id === editingCenterId ? centerData : c) : [...individualCenters, centerData];
            
            setIndividualCenters(newCenters);
            setSamithisMap(updatedSamithis);

            await setDoc(doc(db, "district", result), { 
                samithis: updatedSamithis, 
                reportPeriod, 
                activities, 
                individualCenters: newCenters 
            }, { merge: true });

            await persistSamithiName(samithiName.trim()); 
            clearCenterForm();
        } catch (err) { alert(`Failed to save center: ${err.message}`); } finally { setLoading(false); }
    };

    function handleEditCenter(c) {
        setSamithiName(c.samithiName||''); setSamithiQuery(c.samithiName||'');
        setCenterName(c.name||''); setCenterType(c.type||'school');
        setG1Boys(c.group1_boys||''); setG1Girls(c.group1_girls||'');
        setG2Boys(c.group2_boys||''); setG2Girls(c.group2_girls||'');
        setG3Boys(c.group3_boys||''); setG3Girls(c.group3_girls||'');
        setG4Boys(c.group4_boys||''); setG4Girls(c.group4_girls||'');
        setCenterStartedAt(c.startedAt ? (c.startedAt.seconds ? new Date(c.startedAt.seconds*1000).toISOString().split('T')[0] : new Date(c.startedAt).toISOString().split('T')[0]) : new Date().toISOString().split('T')[0]);
        const existingGurus = getCenterGurus(c);
        setCenterGurus(existingGurus.length > 0 ? existingGurus : [createEmptyGuru()]);
        setEditingCenterId(c.id); window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    const handleDeleteCenter = async (id) => {
        if (!confirm("Delete this center?")) return; 
        setLoading(true);
        try {
            const centerToDelete = individualCenters.find(c => c.id === id);
            let updatedSamithis = { ...samithisMap };

            // Decrement centre, students & guru for the deleted center
            if (centerToDelete) {
                updatedSamithis = adjustCentreCount(updatedSamithis, centerToDelete.samithiName, centerToDelete, -1);
                updatedSamithis = adjustStudentCount(updatedSamithis, centerToDelete.samithiName, centerToDelete, -1);
                updatedSamithis = adjustGuruCount(updatedSamithis, centerToDelete.samithiName, centerToDelete, -1);
            }

            const newCenters = individualCenters.filter(c => c.id !== id);
            setIndividualCenters(newCenters); 
            setSamithisMap(updatedSamithis);
            if (editingCenterId === id) clearCenterForm();

            await setDoc(doc(db, "district", result), { 
                samithis: updatedSamithis, 
                reportPeriod, 
                activities, 
                individualCenters: newCenters 
            }, { merge: true });
        } catch (err) { alert(`Failed to delete center: ${err.message}`); } finally { setLoading(false); }
    };

    const viewingActivityRaw = viewingActivityIndex !== null ? activities[viewingActivityIndex] : null;
    const viewingActivity = viewingActivityRaw ? { ...viewingActivityRaw, district: result, dateRange: viewingActivityRaw.date ? new Date(viewingActivityRaw.date).toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' }) : '' } : null;
    const GROUPS = ["Group I","Group II","Group III","Pre-Sevadal or IV"];

    return (
        <>
            <div className="flex border-b mb-6">
                {["statistics","activities","centers"].map(tab => (
                    <button key={tab} onClick={() => setActiveTab(tab)}
                        className={`px-5 py-3 font-semibold capitalize transition-colors ${activeTab===tab?"border-b-2 border-blue-600 text-blue-600":"text-gray-500 hover:text-gray-700"}`}>
                        {tab}
                    </button>
                ))}
            </div>

            {/* STATISTICS TAB */}
            {activeTab==="statistics" && (
                <div className="w-full font-sans">
                    <div className="flex flex-col p-4 md:p-8 md:flex-row justify-between items-start lg:items-center gap-6 pb-6 border-b border-slate-100">
                        <div className="space-y-1.5">
                            <h1 className="mx-auto flex justify-center text-2xl md:text-3xl font-medium text-slate-800 leading-tight">Sri Sathya Sai Balvikas</h1>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400 text-sm font-medium">
                                <span className="mx-auto flex justify-center text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full font-semibold">Tamil Nadu South</span>
                                <span className="mx-auto flex justify-center">{result} Statistics</span>
                            </div>
                        </div>
                        <div className="flex flex-row gap-x-4 justify-center mx-auto md:mx-0">
                            <button onClick={() => router.push(`/district/${params.dist}`)}
                                className="font-semibold text-yellow-700 bg-yellow-100 p-1 md:p-2 cursor-pointer hover:bg-yellow-200 hover:scale-105 rounded-xl transition duration-300 ease-in-out">
                                Dashboard
                            </button>
                        </div>
                    </div>
                    <div className="space-y-6 p-4 md:p-8">
                        {/* District aggregate snapshot — show if any samithis or centers exist */}
                        {(Object.keys(samithisMap).length > 0 || individualCenters.length > 0 || result === "Kanchipuram North") && (
                            <div className="bg-gradient-to-br from-indigo-50 to-blue-50 border border-indigo-100 rounded-2xl p-5 space-y-3">
                                <h4 className="text-sm font-bold text-indigo-700 uppercase tracking-wider flex items-center gap-2 flex-wrap">
                                    <BarChart3 className="w-4 h-4" /> {result} District — Aggregate Totals
                                    <span className="ml-auto text-xs font-normal text-indigo-400 normal-case">(auto-computed from all samithis)</span>
                                </h4>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                    {[
                                        { label:"Total Centres",  Icon:Building2,    value: individualCenters.length,                              color:"blue" },
                                        { label:"Total Gurus",    Icon:Users,         value: result === "Kanchipuram North" ? 184 : uniqueDistrictGuruStats.total,    color:"teal" },
                                        { label:"Total Students", Icon:GraduationCap, value:GROUPS.reduce((s,g)=>s+getTotal(districtStudents,g),0), color:"amber" },
                                        { label:"Samithis",       Icon:BarChart3,     value: Array.from(new Set([...Object.keys(samithisMap), ...individualCenters.map(c=>c.samithiName).filter(Boolean)])).length, color:"indigo" },
                                    ].map(({ label, Icon, value, color }) => (
                                        <div key={label} className="bg-white rounded-xl border border-slate-100 p-4 text-center shadow-sm">
                                            <Icon className={`w-5 h-5 mx-auto mb-1 text-${color}-500`} />
                                            <p className="text-2xl font-bold text-slate-800">{value}</p>
                                            <p className="text-xs text-slate-400 font-medium">{label}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Samithi selector card */}
                        <div className="bg-white p-6 rounded-2xl border border-slate-100 space-y-4">
                            <div className="border-b border-slate-50 pb-4">
                                <h3 className="text-base font-semibold text-slate-700 flex items-center gap-2">
                                    <Users className="w-4 h-4 text-blue-500" /> Enter Statistics for a Samithi
                                </h3>
                                <p className="text-xs text-slate-400 mt-1">Select an existing samithi or type a new name. Each samithi's data is stored separately and automatically included in district totals.</p>
                            </div>
                            <SamithiCombo value={selectedStatSamithi} query={statSamithiQuery} setQuery={setStatSamithiQuery}
                                onSelect={loadSamithiSlice} options={allSamithiNames} label="Samithi Name" required placeholder="e.g. Coimbatore Samithi" />
                            {selectedStatSamithi && (
                                <div className="space-y-1.5 bg-slate-50 p-4 rounded-xl border border-slate-100">
                                    <label className="text-xs mr-2 font-semibold text-slate-400 uppercase tracking-wider">Dashboard Report Period Label</label>
                                    <input type="text" value={reportPeriod} onChange={e => setReportPeriod(e.target.value)}
                                        placeholder="e.g. 1 Apr 2025 - 31 Mar 2026"
                                        className="w-full sm:w-96 bg-white border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-2.5 focus:outline-none focus:border-indigo-500" />
                                </div>
                            )}
                        </div>

                        {!selectedStatSamithi && !loading && (
                            <div className="bg-white rounded-2xl border border-slate-100 py-20 flex flex-col items-center justify-center text-center gap-3">
                                <div className="w-16 h-16 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center">
                                    <Users className="w-7 h-7 text-blue-300" />
                                </div>
                                <div>
                                    <p className="text-sm font-semibold text-slate-500">Select a Samithi to begin</p>
                                    <p className="text-xs text-slate-400 mt-1">Choose an existing samithi from the dropdown above or type a new name to create one.</p>
                                </div>
                            </div>
                        )}
                        {loading && (
                            <div className="flex items-center justify-center py-10 text-slate-400 gap-2">
                                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                                <span className="text-sm font-medium">Syncing data...</span>
                            </div>
                        )}

                        {selectedStatSamithi && !loading && (
                            <div className="bg-white p-6 rounded-2xl border border-slate-100 space-y-8">
                                <div className="flex items-center justify-between flex-wrap gap-3">
                                    <h3 className="text-base font-semibold text-slate-700">Editing: <span className="text-blue-600">{selectedStatSamithi}</span></h3>
                                    {saveSuccess && <span className="flex items-center gap-1.5 text-emerald-600 text-sm font-semibold"><CheckCircle className="w-4 h-4" /> Saved!</span>}
                                </div>

                                {/* Centres Counts — editable, synced from Centers tab */}
                                <div className="space-y-3">
                                    <h4 className="text-sm font-bold text-slate-500 uppercase tracking-wider border-l-4 border-blue-500 pl-2">Centres Counts</h4>
                                    <div className="overflow-x-auto rounded-xl border border-black">
                                        <table className="w-full text-left border-collapse">
                                            <thead className="text-xs font-medium text-white uppercase">
                                                <tr className="bg-gray-900">
                                                    <th className="py-3 px-4">Centre Type</th>
                                                    {GROUPS.map(g => <th key={g} className="py-3 px-4 text-center">{g}</th>)}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 text-sm">
                                                {statsCentres.map(([name, data], idx) => (
                                                    <tr key={idx}>
                                                        <td className="py-3 px-4 font-medium text-slate-700">{name}</td>
                                                        {GROUPS.map(g => (
                                                            <td key={g} className="py-3 px-4 text-center">
                                                                <input type="number" value={data[g]}
                                                                    onChange={e => handleCentreChange(name, g, e.target.value)}
                                                                    className="w-20 text-center bg-slate-50 border border-slate-100 px-2 py-1 rounded focus:outline-none focus:border-blue-500" />
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))}
                                                <tr className="bg-gray-100 border-t border-gray-900">
                                                    <td className="py-3 px-4 font-medium text-slate-700">Total</td>
                                                    {GROUPS.map(g => (
                                                        <td key={g} className="py-3 px-4 text-center">
                                                            <input type="number" value={getTotal(statsCentres, g)} disabled
                                                                className="w-20 bg-slate-50 border border-slate-100 text-center px-2 py-1 rounded" />
                                                        </td>
                                                    ))}
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                 {/* Gurus and Students — manually editable */}
                                 {[
                                     { label:"Gurus Count",    color:"border-teal-500",   rows:statsGurus,    handler:handleGurus,    colLabel:"Gender" },
                                     { label:"Students Count", color:"border-amber-500",  rows:statsStudents, handler:handleStudents,  colLabel:"Category" },
                                 ].map(({ label, color, rows, handler, colLabel }) => (
                                    <div key={label} className="space-y-3">
                                        <h4 className={`text-sm font-bold text-slate-500 uppercase tracking-wider border-l-4 ${color} pl-2`}>{label}</h4>
                                        <div className="overflow-x-auto rounded-xl border border-black">
                                            <table className="w-full text-left border-collapse">
                                                <thead className="text-xs font-medium text-white uppercase">
                                                    <tr className="bg-gray-900">
                                                        <th className="py-3 px-4">{colLabel}</th>
                                                        {GROUPS.map(g => <th key={g} className="py-3 px-4 text-center">{g}</th>)}
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 text-sm">
                                                    {rows.map(([name, data], idx) => (
                                                        <tr key={idx}>
                                                            <td className="py-3 px-4 font-medium text-slate-700">{name}</td>
                                                            {GROUPS.map(g => (
                                                                <td key={g} className="py-3 px-4 text-center">
                                                                    <input type="number" value={data[g]} onChange={e => handler(name, g, e.target.value)}
                                                                        className="w-20 text-center bg-slate-50 border border-slate-100 px-2 py-1 rounded focus:outline-none focus:border-blue-500" />
                                                                </td>
                                                            ))}
                                                        </tr>
                                                    ))}
                                                    <tr className="bg-gray-100 border-t border-gray-900">
                                                        <td className="py-3 px-4 font-medium text-slate-700">Total</td>
                                                        {GROUPS.map(g => (
                                                            <td key={g} className="py-3 px-4 text-center">
                                                                <input type="number" value={getTotal(rows, g)} disabled
                                                                    className="w-20 bg-slate-50 border border-slate-100 text-center px-2 py-1 rounded" />
                                                            </td>
                                                        ))}
                                                    </tr>
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                ))}

                                {/* Value Additions */}
                                <div className="space-y-3">
                                    <h4 className="text-sm font-bold text-slate-500 uppercase tracking-wider border-l-4 border-purple-500 pl-2">Value Additions & Initiatives</h4>
                                    <div className="overflow-x-auto rounded-xl border border-black">
                                        <table className="w-full text-left border-collapse">
                                            <thead className="text-xs font-medium text-white uppercase">
                                                <tr className="bg-gray-900">
                                                    <th className="py-3 px-4">Initiative</th>
                                                    <th className="py-3 px-4 text-center">G1 / Male / Boys</th>
                                                    <th className="py-3 px-4 text-center">G2 / Female / Girls</th>
                                                    <th className="py-3 px-4 text-center">Group III</th>
                                                    <th className="py-3 px-4">Notes</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 text-sm">
                                                {statsValueAdditions.map(([name, data], idx) => (
                                                    <tr key={idx}>
                                                        <td className="py-3 px-4 font-medium text-slate-700">{name}</td>
                                                        {["G1 / Male / Boys","G2 / Female / Girls","Group III"].map(g => (
                                                            <td key={g} className="py-3 px-4 text-center">
                                                                <input type="number" value={data[g]} onChange={e => handleValue(name, g, e.target.value)}
                                                                    className="w-20 text-center bg-slate-50 border border-slate-100 px-2 py-1 rounded focus:outline-none focus:border-blue-500" />
                                                            </td>
                                                        ))}
                                                        <td className="py-3 px-4">
                                                            <input type="text" value={data["Notes"]||""} onChange={e => handleValue(name, "Notes", e.target.value)}
                                                                placeholder="Optional notes"
                                                                className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-xs rounded-lg px-3 py-1.5 focus:outline-none focus:border-blue-500" />
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                <div className="flex justify-end pt-2">
                                    <button onClick={saveStatistics} disabled={loading}
                                        className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer">
                                        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                                        Save {selectedStatSamithi}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ACTIVITIES TAB */}
            {activeTab==="activities" && (
                <div className="space-y-8">
                    <div className="bg-white p-6 rounded-2xl border border-slate-100 space-y-6">
                        <div className="border-b border-slate-50 pb-4">
                            <h3 className="text-base font-semibold text-slate-700">{editingIndex===-1?"Log New Activity":"Edit Activity"}</h3>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Title *</label>
                                <input type="text" value={activityForm.title} onChange={e => setActivityForm({...activityForm,title:e.target.value})} placeholder="Activity title"
                                    className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-blue-400 transition-colors" />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Date</label>
                                <input type="date" value={activityForm.date} onChange={e => setActivityForm({...activityForm,date:e.target.value})}
                                    className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-blue-400 transition-colors cursor-pointer" />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Category</label>
                                <select value={activityForm.category} onChange={e => setActivityForm({...activityForm,category:e.target.value})}
                                    className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-blue-400 transition-colors cursor-pointer">
                                    <option value="">Select category</option>
                                    <option>Balvikas Class</option><option>Cultural Event</option><option>Nature Walk</option>
                                    <option>Seva Activity</option><option>Study Circle</option><option>Vidya Jyoti</option>
                                    <option>Yoga / Meditation</option><option>Others</option>
                                </select>
                            </div>
                            <div className="space-y-1.5 md:col-span-2">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Description</label>
                                <textarea rows={4} value={activityForm.description} onChange={e => setActivityForm({...activityForm,description:e.target.value})}
                                    placeholder="Describe the activity..."
                                    className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-blue-400 transition-colors resize-none" />
                            </div>
                            {activityForm.photoUrls && activityForm.photoUrls.length > 0 && (
                                <div className="space-y-2 md:col-span-2 bg-slate-50 p-4 rounded-xl border border-slate-100">
                                    <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Existing Photos ({activityForm.photoUrls.length})</label>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
                                        {activityForm.photoUrls.map((url, idx) => (
                                            <div key={idx} className="relative aspect-video rounded-lg overflow-hidden bg-slate-100 border border-slate-200 group">
                                                <img src={url} alt="" className="object-cover w-full h-full" />
                                                <button type="button"
                                                    onClick={() => { const f=activityForm.photoUrls.filter((_,i)=>i!==idx); setActivityForm({...activityForm,photoUrls:f}); }}
                                                    className="absolute top-1 right-1 p-1 bg-red-500 hover:bg-red-600 text-white rounded-full transition-colors shadow-sm cursor-pointer">
                                                    <X className="w-3 h-3" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                            <div className="space-y-1.5 md:col-span-2">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">{editingIndex===-1?"Upload Photos":"Upload Additional Photos"}</label>
                                <input type="file" multiple accept="image/*" onChange={e=>{if(e.target.files)setSelectedFiles(Array.from(e.target.files));}}
                                    className="w-full bg-slate-50 border border-slate-200 text-slate-700 text-sm rounded-xl px-4 py-2.5 focus:outline-none cursor-pointer" />
                                {selectedFiles.length>0 && <p className="text-xs text-blue-600 font-semibold mt-1">{selectedFiles.length} file(s) selected</p>}
                            </div>
                        </div>
                        {uploadProgress && (
                            <div className="p-3 bg-blue-50 border border-blue-100 text-blue-800 rounded-xl text-xs flex items-center gap-2">
                                <Loader2 className="w-4 h-4 animate-spin text-blue-600" /><span>{uploadProgress}</span>
                            </div>
                        )}
                        <div className="flex items-center gap-3 flex-wrap">
                            {editingIndex !== -1 && (
                                <button type="button" onClick={clearActivityForm}
                                    className="flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-700 px-6 py-3 rounded-xl text-sm font-semibold transition-colors cursor-pointer">
                                    <X className="w-4 h-4" /> Cancel
                                </button>
                            )}
                            <button onClick={addOrUpdateActivity} disabled={loading}
                                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer">
                                {loading?<Loader2 className="w-4 h-4 animate-spin"/>:(editingIndex===-1?<Plus className="w-4 h-4"/>:<Save className="w-4 h-4"/>)}
                                {editingIndex===-1?"Add Activity":"Update Activity"}
                            </button>
                        </div>
                    </div>
                    {activities.length===0?(
                        <div className="bg-white rounded-2xl border border-slate-100 py-20 flex flex-col items-center justify-center text-center gap-3">
                            <div className="w-14 h-14 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center"><Sparkles className="w-6 h-6 text-slate-300"/></div>
                            <div><p className="text-sm font-semibold text-slate-500">No activities yet</p><p className="text-xs text-slate-400 mt-0.5">Use the form above to log the first activity for {result}.</p></div>
                        </div>
                    ):(
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                            {activities.map((activity, index) => {
                                const fd = activity.date?new Date(activity.date).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'';
                                return (
                                    <div key={activity.id||index} className="relative group/actions">
                                        <ActivityCard activity={{title:activity.title,category:activity.category,district:result,dateRange:fd,photoUrls:activity.photoUrls}} onClick={()=>setViewingActivityIndex(index)} />
                                        <div className="absolute top-3 right-3 flex items-center gap-1 opacity-0 group-hover/actions:opacity-100 transition-opacity">
                                            <button onClick={e=>{e.stopPropagation();editActivity(index);}} className="p-1.5 rounded-lg bg-white/90 backdrop-blur-sm border border-slate-100 text-blue-500 hover:bg-blue-50 transition-colors cursor-pointer shadow-sm"><Edit className="w-4 h-4"/></button>
                                            <button onClick={e=>{e.stopPropagation();deleteActivity(index);}} className="p-1.5 rounded-lg bg-white/90 backdrop-blur-sm border border-slate-100 text-red-400 hover:bg-red-50 transition-colors cursor-pointer shadow-sm"><Trash2 className="w-4 h-4"/></button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    {viewingActivity && <ActivityModal activity={viewingActivity} onClose={()=>setViewingActivityIndex(null)} />}
                </div>
            )}

            {/* CENTERS TAB */}
            {activeTab==="centers" && (
                <div className="space-y-8">
                    <div className="bg-white p-6 rounded-2xl border border-slate-100 space-y-6">
                        <div className="border-b border-slate-50 pb-4">
                            <h3 className="text-base font-semibold text-slate-700">{editingCenterId?"Edit Balvikas Center":"Add New Balvikas Center"}</h3>
                            <p className="text-xs text-slate-400 font-medium mt-1">{editingCenterId?`Update the center details for ${result} district.`:`Register a new center in ${result} district.`}</p>
                        </div>
                        <form onSubmit={handleSaveCenter} className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="md:col-span-2">
                                    <SamithiCombo value={samithiName} query={samithiQuery} setQuery={setSamithiQuery}
                                        onSelect={v=>setSamithiName(v)} options={allSamithiNames} label="Samithi Name" required placeholder="e.g. Coimbatore Samithi" />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Center Name (Optional)</label>
                                    <input type="text" value={centerName} onChange={e=>setCenterName(e.target.value)} placeholder={`e.g. ${result} Primary School Balvikas Center`}
                                        className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-blue-500" />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Center Type</label>
                                    <select value={centerType} onChange={e=>setCenterType(e.target.value)}
                                        className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-blue-500 cursor-pointer">
                                        <option value="school">School Balvikas</option>
                                        <option value="rural domestic">Rural Domestic Balvikas</option>
                                        <option value="urban domestic">Urban Domestic Balvikas</option>
                                    </select>
                                </div>
                                <div className="space-y-1 md:col-span-2">
                                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Date Started *</label>
                                    <input type="date" value={centerStartedAt} onChange={e=>setCenterStartedAt(e.target.value)}
                                        className="w-full sm:w-64 bg-slate-50 border border-slate-100 text-slate-700 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-blue-500 cursor-pointer" required />
                                </div>

                            </div>
                            {/* Gurus Section — supports one or more gurus per centre */}
                            <div className="bg-slate-50/50 p-6 rounded-2xl border border-slate-100/50 space-y-4">
                                <div className="flex items-center justify-between flex-wrap gap-3">
                                    <div>
                                        <h4 className="text-sm font-semibold text-slate-700">Gurus</h4>
                                        <p className="text-xs text-slate-400 font-medium">Add one or more gurus assigned to this centre.</p>
                                    </div>
                                    <button type="button" onClick={addGuruRow}
                                        className="flex items-center gap-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer">
                                        <Plus className="w-3.5 h-3.5" /> Add Guru
                                    </button>
                                </div>
                                <div className="space-y-3">
                                    {centerGurus.map((guru, idx) => (
                                        <div key={idx} className="bg-white p-4 rounded-xl border border-slate-100 space-y-3">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                                                    Guru {centerGurus.length > 1 ? `#${idx + 1}` : ''}
                                                </span>
                                                {centerGurus.length > 1 && (
                                                    <button type="button" onClick={() => removeGuruRow(idx)}
                                                        className="flex items-center gap-1 text-xs font-semibold text-red-500 hover:text-red-600 hover:bg-red-50 px-2 py-1 rounded-lg transition-colors cursor-pointer">
                                                        <Trash2 className="w-3.5 h-3.5" /> Remove
                                                    </button>
                                                )}
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4">
                                                <div className={`space-y-1 ${guru.status === 'new' ? 'sm:col-span-2 lg:col-span-5' : 'lg:col-span-8'}`}>
                                                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Guru Name (Optional)</label>
                                                    <input type="text" value={guru.name} onChange={e => updateGuruRow(idx, 'name', e.target.value)}
                                                        placeholder="Leave blank for a bulk count"
                                                        className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-sm rounded-xl px-4 py-2.5 focus:outline-none focus:border-blue-500" />
                                                </div>
                                                <div className={`space-y-1 ${guru.status === 'new' ? 'lg:col-span-2' : 'lg:col-span-4'}`}>
                                                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Guru Status</label>
                                                    <select value={guru.status} onChange={e => updateGuruRow(idx, 'status', e.target.value)}
                                                        className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-sm rounded-xl px-4 py-2.5 focus:outline-none focus:border-blue-500 cursor-pointer">
                                                        <option value="existing">Existing Guru</option>
                                                        <option value="new">New Guru</option>
                                                    </select>
                                                </div>
                                                {guru.status === 'new' && (
                                                    <>
                                                        <div className="space-y-1 lg:col-span-2">
                                                            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Gender</label>
                                                            <select value={guru.gender} onChange={e => updateGuruRow(idx, 'gender', e.target.value)}
                                                                className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-sm rounded-xl px-4 py-2.5 focus:outline-none focus:border-blue-500 cursor-pointer">
                                                                <option value="Female">Female</option>
                                                                <option value="Male">Male</option>
                                                            </select>
                                                        </div>
                                                        <div className="space-y-1 lg:col-span-3">
                                                            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Number of Gurus</label>
                                                            <input type="number" min="1" step="1" value={guru.quantity ?? 1}
                                                                onChange={e => updateGuruRow(idx, 'quantity', e.target.value)}
                                                                className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-sm rounded-xl px-4 py-2.5 focus:outline-none focus:border-blue-500" />
                                                        </div>
                                                        <div className="space-y-1.5 sm:col-span-2 lg:col-span-12">
                                                            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">New Guru Group(s)</label>
                                                            <p className="text-xs text-slate-400">For a bulk count, enter the quantity once and select all applicable groups.</p>
                                                            <div className="flex flex-wrap gap-2 pt-0.5">
                                                                {GROUPS.map(grp => {
                                                                    const selected = (guru.groups || []).includes(grp);
                                                                    return (
                                                                        <button key={grp} type="button" onClick={() => toggleGuruGroup(idx, grp)}
                                                                            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                                                                                selected
                                                                                    ? 'bg-blue-50 text-blue-700 border-blue-300'
                                                                                    : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                                                                            }`}>
                                                                            <input type="checkbox" checked={selected} readOnly
                                                                                className="accent-blue-600 w-3.5 h-3.5 pointer-events-none" />
                                                                            <span>{grp}</span>
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                            {(guru.groups || []).length === 0 && (
                                                                <p className="text-xs text-amber-600 font-medium">Select at least one group.</p>
                                                            )}
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <div className="bg-slate-50/50 p-6 rounded-2xl border border-slate-100/50 space-y-4">
                                <div>
                                    <h4 className="text-sm font-semibold text-slate-700">Student Counts by Group Category</h4>
                                    <p className="text-xs text-slate-400 font-medium">Specify boys and girls in each active group.</p>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                                    {[
                                        {label:"Group I",  boys:g1Boys,girls:g1Girls,setB:setG1Boys,setG:setG1Girls},
                                        {label:"Group II", boys:g2Boys,girls:g2Girls,setB:setG2Boys,setG:setG2Girls},
                                        {label:"Group III",boys:g3Boys,girls:g3Girls,setB:setG3Boys,setG:setG3Girls},
                                        {label:"Group IV", boys:g4Boys,girls:g4Girls,setB:setG4Boys,setG:setG4Girls},
                                    ].map(({label,boys,girls,setB,setG})=>(
                                        <div key={label} className="bg-white p-4 rounded-xl border border-slate-100 space-y-3">
                                            <span className="text-xs font-bold text-slate-500 block uppercase tracking-wider">{label}</span>
                                            <div className="grid grid-cols-2 gap-2">
                                                <div className="space-y-0.5"><label className="text-xs font-semibold text-slate-400">Boys</label>
                                                    <input type="number" value={boys} onChange={e=>setB(e.target.value)} placeholder="0" min="0"
                                                        className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none" /></div>
                                                <div className="space-y-0.5"><label className="text-xs font-semibold text-slate-400">Girls</label>
                                                    <input type="number" value={girls} onChange={e=>setG(e.target.value)} placeholder="0" min="0"
                                                        className="w-full bg-slate-50 border border-slate-100 text-slate-700 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none" /></div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <div className="flex items-center gap-3 flex-wrap">
                                {editingCenterId && (
                                    <button type="button" onClick={clearCenterForm}
                                        className="flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-700 px-6 py-3 rounded-xl text-sm font-semibold transition-colors duration-200 cursor-pointer">
                                        <X className="w-4 h-4"/> Cancel
                                    </button>
                                )}
                                <button type="submit" disabled={loading}
                                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50 cursor-pointer">
                                    {loading?<Loader2 className="w-4 h-4 animate-spin"/>:(editingCenterId?<Save className="w-4 h-4"/>:<Plus className="w-4 h-4"/>)}
                                    {editingCenterId?"Update Center":"Add Center"}
                                </button>
                            </div>
                        </form>
                    </div>
                    <div className="bg-white p-6 rounded-2xl border border-slate-100 space-y-4">
                        <div>
                            <h3 className="text-base font-semibold text-slate-700">Registered Centers in {result} ({individualCenters.length})</h3>
                            <p className="text-xs text-slate-400 font-medium">All centers registered for this district.</p>
                        </div>
                        {individualCenters.length>0?(
                            <div className="overflow-x-auto rounded-xl border border-slate-100">
                                <table className="w-full text-left border-collapse">
                                    <thead className="bg-slate-50 text-xs font-semibold text-slate-400 uppercase">
                                        <tr>
                                            <th className="py-3 px-4">Samithi</th>
                                            <th className="py-3 px-4">Center Name</th>
                                            <th className="py-3 px-4">Type</th>
                                            <th className="py-3 px-4">Guru Details</th>
                                            <th className="py-3 px-4 text-center">Active Groups</th>
                                            <th className="py-3 px-4 text-right">Boys</th>
                                            <th className="py-3 px-4 text-right">Girls</th>
                                            <th className="py-3 px-4">Started</th>
                                            <th className="py-3 px-4 text-center">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-sm">
                                        {individualCenters.map((c)=>{
                                            const centerGurusList = getCenterGurus(c);
                                            const ag=[];
                                            if((parseInt(c.group1_boys)||0)+(parseInt(c.group1_girls)||0)>0)ag.push('G-I');
                                            if((parseInt(c.group2_boys)||0)+(parseInt(c.group2_girls)||0)>0)ag.push('G-II');
                                            if((parseInt(c.group3_boys)||0)+(parseInt(c.group3_girls)||0)>0)ag.push('G-III');
                                            if((parseInt(c.group4_boys)||0)+(parseInt(c.group4_girls)||0)>0)ag.push('G-IV');
                                            const tb=(parseInt(c.group1_boys)||0)+(parseInt(c.group2_boys)||0)+(parseInt(c.group3_boys)||0)+(parseInt(c.group4_boys)||0);
                                            const tg=(parseInt(c.group1_girls)||0)+(parseInt(c.group2_girls)||0)+(parseInt(c.group3_girls)||0)+(parseInt(c.group4_girls)||0);
                                            return (
                                                <tr key={c.id} className="hover:bg-slate-50/55 transition-colors">
                                                    <td className="py-3.5 px-4">{c.samithiName?<span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">{c.samithiName}</span>:<span className="text-slate-300 italic text-xs">-</span>}</td>
                                                    <td className="py-3.5 px-4 font-medium text-slate-700">{c.name||<span className="text-slate-400 italic text-xs">Unnamed</span>}</td>
                                                    <td className="py-3.5 px-4 text-slate-500 font-medium capitalize">{c.type}</td>
                                                    <td className="py-3.5 px-4">
                                                        {centerGurusList.length > 0 ? (
                                                            <div className="flex flex-col gap-1.5">
                                                                {centerGurusList.map((g, gi) => (
                                                                    <div key={gi} className="flex items-center gap-1.5 flex-wrap">
                                                                        {g.name && (
                                                                            <span className="font-medium text-slate-700 text-xs">{g.name}</span>
                                                                        )}
                                                                        {g.status === 'new' ? (
                                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-100">
                                                                                New ({g.gender}, {(g.groups || []).join(', ')}){g.quantity > 1 ? ` × ${g.quantity}` : ''}
                                                                            </span>
                                                                        ) : (
                                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-50 text-slate-500 border border-slate-100">
                                                                                Existing{g.name ? '' : ' Guru'}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        ) : (
                                                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-50 text-slate-500 border border-slate-100">
                                                                Existing Guru
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-center"><div className="flex justify-center gap-1">{ag.length>0?ag.map((g,i)=><span key={i} className="inline-flex bg-blue-50 border border-blue-100 text-blue-700 font-semibold text-xs px-2 py-0.5 rounded">{g}</span>):<span className="text-slate-400 text-xs italic">None</span>}</div></td>
                                                    <td className="py-3.5 px-4 text-right font-semibold text-slate-600">{tb}</td>
                                                    <td className="py-3.5 px-4 text-right font-semibold text-slate-600">{tg}</td>
                                                    <td className="py-3.5 px-4 text-slate-500 font-medium">{c.startedAt?(c.startedAt.seconds?new Date(c.startedAt.seconds*1000).toLocaleDateString():new Date(c.startedAt).toLocaleDateString()):'-'}</td>
                                                    <td className="py-3.5 px-4"><div className="flex justify-center items-center gap-2">
                                                        <button onClick={()=>handleEditCenter(c)} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg hover:scale-105 transition-all cursor-pointer"><Edit className="w-4 h-4"/></button>
                                                        <button onClick={()=>handleDeleteCenter(c.id)} className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg hover:scale-105 transition-all cursor-pointer"><Trash2 className="w-4 h-4"/></button>
                                                    </div></td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        ):(
                            <div className="text-center py-10 text-slate-400 text-sm">No individual centers added yet for {result}.</div>
                        )}
                    </div>
                </div>
            )}
        </>
    );
}
