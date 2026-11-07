import { a as R } from "./rolldown-runtime-W-g5d7YK.js";
import { Xt as w } from "./vendor-q5a32Gum.js";
import { n as E, t as S } from "./vendor-react-CGL_v8wC.js";
import { i as N } from "./vendor-animation-yHurUCB4.js";
import { S as B, f as P, g as L, l as T, p as _, s as C, y as I } from "./vendor-3d-C8-fuoYx.js";
var n = R(w(), 1)
    , e = N();
function k(a, f, l) {
    const m = (90 - a) * (Math.PI / 180)
        , x = (f + 180) * (Math.PI / 180);
    return new B(-(l * Math.sin(m) * Math.sin(x)), l * Math.cos(m), l * Math.sin(m) * Math.cos(x))
}
function z() {
    const a = (0,
        n.useRef)(null)
        , f = (0,
            n.useRef)(null)
        , l = (0,
            n.useRef)(null)
        , [m, x] = (0,
            n.useState)(null)
        , d = 1200
        , u = 80;
    (0,
        n.useEffect)(() => {
            new I().load("/logo.png", t => {
                t.colorSpace = L,
                    x(t)
            }
                , void 0, t => console.error("Error loading logo texture:", t))
        }
            , []),
        (0,
            n.useEffect)(() => () => {
                a.current && a.current.traverse(t => {
                    (t instanceof T || t instanceof C || t instanceof P) && (t.geometry && t.geometry.dispose(),
                        t.material && (Array.isArray(t.material) ? t.material.forEach(r => r.dispose()) : t.material.dispose()))
                }
                )
            }
                , []);
    const A = (0,
        n.useMemo)(() => {
            const t = new Float32Array(d * 3)
                , r = Math.PI * (3 - Math.sqrt(5));
            for (let s = 0; s < d; s++) {
                const i = 1 - s / (d - 1) * 2
                    , c = Math.sqrt(1 - i * i)
                    , p = r * s
                    , o = Math.cos(p) * c
                    , h = Math.sin(p) * c;
                t[s * 3] = o * u,
                    t[s * 3 + 1] = i * u,
                    t[s * 3 + 2] = h * u
            }
            return t
        }
            , [d, u])
        , j = (0,
            n.useMemo)(() => [{
                name: "New York",
                lat: 40.7128,
                lon: -74.006
            }, {
                name: "London",
                lat: 51.5074,
                lon: -.1278
            }, {
                name: "Tokyo",
                lat: 35.6762,
                lon: 139.6503
            }, {
                name: "Sydney",
                lat: -33.8688,
                lon: 151.2093
            }, {
                name: "Mumbai",
                lat: 19.076,
                lon: 72.8777
            }, {
                name: "Frankfurt",
                lat: 50.1109,
                lon: 8.6821
            }, {
                name: "Singapore",
                lat: 1.3521,
                lon: 103.8198
            }, {
                name: "Dubai",
                lat: 25.2048,
                lon: 55.2708
            }, {
                name: "Sao Paulo",
                lat: -23.5505,
                lon: -46.6333
            }, {
                name: "Cape Town",
                lat: -33.9249,
                lon: 18.4241
            }], [])
        , g = (0,
            n.useMemo)(() => j.map(t => ({
                name: t.name,
                vector: k(t.lat, t.lon, u)
            })), [j, u])
        , y = (0,
            n.useMemo)(() => [{
                from: 0,
                to: 1
            }, {
                from: 1,
                to: 5
            }, {
                from: 5,
                to: 7
            }, {
                from: 7,
                to: 4
            }, {
                from: 4,
                to: 6
            }, {
                from: 6,
                to: 2
            }, {
                from: 2,
                to: 3
            }, {
                from: 0,
                to: 8
            }, {
                from: 8,
                to: 9
            }, {
                from: 9,
                to: 7
            }, {
                from: 6,
                to: 3
            }].map(({ from: t, to: r }) => {
                const s = g[t].vector
                    , i = g[r].vector
                    , c = new B().addVectors(s, i).multiplyScalar(.5)
                    , p = c.length()
                    , o = s.distanceTo(i) * .28;
                c.normalize().multiplyScalar(p + o);
                const h = new _(s, c, i);
                return {
                    points: h.getPoints(50),
                    curve: h,
                    speed: .15 + Math.random() * .1,
                    offset: Math.random()
                }
            }
            ), [g])
        , M = (0,
            n.useRef)([]);
    return E(t => {
        const r = t.clock.getElapsedTime()
            , s = r * .05
            , i = Math.sin(r * .03) * .05
            , c = t.pointer.x * .25
            , p = t.pointer.y * .15;
        if (a.current && (a.current.rotation.y += (c + s - a.current.rotation.y) * .05,
            a.current.rotation.x += (p + i - a.current.rotation.x) * .05),
            f.current) {
            const o = 1 + Math.sin(r * 2.5) * .04;
            f.current.scale.set(o, o, 1)
        }
        if (l.current) {
            const o = 1 + Math.sin(r * 2.5 + 1.2) * .06;
            l.current.scale.set(o, o, 1)
        }
        y.forEach((o, h) => {
            const v = M.current[h];
            if (v) {
                const b = (r * o.speed + o.offset) % 1
                    , G = o.curve.getPointAt(b);
                v.position.copy(G)
            }
        }
        )
    }
    ),
        (0,
            e.jsxs)("group", {
                children: [(0,
                    e.jsxs)("group", {
                        position: [0, 0, 0],
                        children: [(0,
                            e.jsxs)("mesh", {
                                children: [(0,
                                    e.jsx)("ringGeometry", {
                                        args: [55.5, 57, 64]
                                    }), (0,
                                        e.jsx)("meshBasicMaterial", {
                                            color: "#0B2545",
                                            transparent: !0,
                                            opacity: .95,
                                            side: 2
                                        })]
                            }), (0,
                                e.jsxs)("mesh", {
                                    ref: f,
                                    children: [(0,
                                        e.jsx)("ringGeometry", {
                                            args: [57.5, 59, 64]
                                        }), (0,
                                            e.jsx)("meshBasicMaterial", {
                                                color: "#00A8E8",
                                                transparent: !0,
                                                opacity: .6,
                                                side: 2
                                            })]
                                }), (0,
                                    e.jsxs)("mesh", {
                                        ref: l,
                                        children: [(0,
                                            e.jsx)("ringGeometry", {
                                                args: [61, 63, 64]
                                            }), (0,
                                                e.jsx)("meshBasicMaterial", {
                                                    color: "#0B2545",
                                                    transparent: !0,
                                                    opacity: .3,
                                                    side: 2
                                                })]
                                    }), m && (0,
                                        e.jsxs)("mesh", {
                                            children: [(0,
                                                e.jsx)("circleGeometry", {
                                                    args: [56, 64]
                                                }), (0,
                                                    e.jsx)("meshBasicMaterial", {
                                                        map: m,
                                                        transparent: !0,
                                                        depthWrite: !1,
                                                        side: 2
                                                    })]
                                        })]
                    }), (0,
                        e.jsxs)("group", {
                            ref: a,
                            children: [(0,
                                e.jsxs)("points", {
                                    children: [(0,
                                        e.jsx)("bufferGeometry", {
                                            children: (0,
                                                e.jsx)("bufferAttribute", {
                                                    attach: "attributes-position",
                                                    args: [A, 3]
                                                })
                                        }), (0,
                                            e.jsx)("pointsMaterial", {
                                                color: "#0B2545",
                                                size: 2.2,
                                                sizeAttenuation: !0,
                                                transparent: !0,
                                                opacity: .85
                                            })]
                                }), g.map((t, r) => (0,
                                    e.jsxs)("group", {
                                        position: t.vector.toArray(),
                                        children: [(0,
                                            e.jsxs)("mesh", {
                                                children: [(0,
                                                    e.jsx)("sphereGeometry", {
                                                        args: [1.8, 8, 8]
                                                    }), (0,
                                                        e.jsx)("meshBasicMaterial", {
                                                            color: "#00A8E8",
                                                            transparent: !0,
                                                            opacity: 1
                                                        })]
                                            }), (0,
                                                e.jsxs)("mesh", {
                                                    rotation: [Math.PI / 2, 0, 0],
                                                    children: [(0,
                                                        e.jsx)("ringGeometry", {
                                                            args: [2, 3.8, 16]
                                                        }), (0,
                                                            e.jsx)("meshBasicMaterial", {
                                                                color: "#0B2545",
                                                                side: 2,
                                                                transparent: !0,
                                                                opacity: .65
                                                            })]
                                                })]
                                    }, r)), y.map((t, r) => (0,
                                        e.jsxs)("line", {
                                            children: [(0,
                                                e.jsx)("bufferGeometry", {
                                                    children: (0,
                                                        e.jsx)("bufferAttribute", {
                                                            attach: "attributes-position",
                                                            args: [new Float32Array(t.points.flatMap(s => s.toArray())), 3]
                                                        })
                                                }), (0,
                                                    e.jsx)("lineBasicMaterial", {
                                                        color: "#0B2545",
                                                        transparent: !0,
                                                        opacity: .45
                                                    })]
                                        }, r)), y.map((t, r) => (0,
                                            e.jsxs)("mesh", {
                                                ref: s => {
                                                    s && (M.current[r] = s)
                                                }
                                                ,
                                                children: [(0,
                                                    e.jsx)("sphereGeometry", {
                                                        args: [1.2, 8, 8]
                                                    }), (0,
                                                        e.jsx)("meshBasicMaterial", {
                                                            color: "#00A8E8",
                                                            transparent: !0,
                                                            opacity: 1
                                                        })]
                                            }, `photon-${r}`))]
                        })]
            })
}
function D() {
    return (0,
        e.jsx)("div", {
            ref: (0,
                n.useRef)(null),
            className: "w-full h-full min-h-[420px] md:min-h-[580px] relative select-none cursor-grab active:cursor-grabbing",
            children: (0,
                e.jsx)(n.Suspense, {
                    fallback: (0,
                        e.jsx)("div", {
                            className: "absolute inset-0 flex items-center justify-center",
                            children: (0,
                                e.jsxs)("div", {
                                    className: "flex flex-col items-center gap-3",
                                    children: [(0,
                                        e.jsx)("div", {
                                            className: "w-12 h-12 border-2 border-accent-cyan border-t-transparent rounded-full animate-spin"
                                        }), (0,
                                            e.jsx)("span", {
                                                className: "font-orbitron text-xs text-text-muted tracking-widest",
                                                children: "CONTAINING QUANTUM GRID..."
                                            })]
                                })
                        }),
                    children: (0,
                        e.jsxs)(S, {
                            camera: {
                                position: [0, 0, 275],
                                fov: 45
                            },
                            dpr: [1, 1.5],
                            gl: {
                                antialias: !0,
                                alpha: !0,
                                powerPreference: "high-performance"
                            },
                            performance: {
                                min: .5
                            },
                            children: [(0,
                                e.jsx)("ambientLight", {
                                    intensity: 1.5
                                }), (0,
                                    e.jsx)("pointLight", {
                                        position: [150, 100, 100],
                                        intensity: 2.5,
                                        color: "#0B2545"
                                    }), (0,
                                        e.jsx)("pointLight", {
                                            position: [-150, -100, -100],
                                            intensity: 2,
                                            color: "#00A8E8"
                                        }), (0,
                                            e.jsx)("directionalLight", {
                                                position: [0, 100, 50],
                                                intensity: 1.8,
                                                color: "#0B2545"
                                            }), (0,
                                                e.jsx)(z, {})]
                        })
                })
        })
}
export { D as EarthCanvas };
