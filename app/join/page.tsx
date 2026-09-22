import { PolishedIcon } from "@/components/ui/polished-icon";
import Link from "next/link";
import { ShoppingBag, Car, Store, Shield, ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
/**
 * The four ways in. Three are self-service; the fourth is not.
 *
 * The operator card used to link straight to /admin, which is locked to
 * ADMIN_EMAILS and answers 503 to everyone else -- so a member of the public
 * was invited to join as an operator and met a locked door, and every visitor
 * to this page fired a prefetch that always failed. Operators are appointed
 * rather than signed up, so the card now says that and routes to sign-in,
 * which returns an operator to /admin and tells anybody else what happened.
 */
const roles=[{href:"/onboard/customer",title:"Make room for your day.",label:"CUSTOMERS",description:"Explore merchants, plan with Noah and keep your requests together.",icon:ShoppingBag},{href:"/onboard/driver",title:"Move things forward.",label:"GENERALS",description:"A General is an independent driver and delivery partner. Set up your profile and documents, then review available work.",icon:Car},{href:"/onboard/merchant",title:"Bring your business.",label:"MERCHANTS",description:"Create your merchant profile, list products and manage incoming requests.",icon:Store},{href:"/auth/sign-in?next=%2Fadmin",title:"See the bigger picture.",label:"OPERATORS",description:"The control tower is for appointed NOWWW operators. Sign in with your operator account to review orders, merchant activity and exceptions.",icon:Shield}];
export default function JoinPage(){return <AppShell><main id="main-content" className="container-app pb-20"><header className="page-intro"><span className="eyebrow">FIND YOUR PLACE</span><h1>A little more possibility.</h1><p>One platform. Choose how you want to be part of it.</p></header><div className="grid gap-5 md:grid-cols-2">{roles.map((r,index)=><Link key={r.href} href={r.href} className="surface-panel role-card p-7 group"><div className="flex justify-between items-center mb-7"><PolishedIcon icon={r.icon} tone={["mint","blue","peach","rose"][index]} /><span className="role-card-arrow"><ArrowUpRight size={18}/></span></div><span className="eyebrow">{r.label}</span><h2 className="text-2xl my-3">{r.title}</h2><p className="text-muted text-sm leading-relaxed max-w-sm">{r.description}</p></Link>)}</div><p className="text-sm text-muted mt-8">Already have an account? <Link className="text-primary underline" href="/auth/sign-in">Sign in</Link>.</p></main></AppShell>}