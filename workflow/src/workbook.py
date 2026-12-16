"""Generate the native Tableau views from R outputs and the two network tabs."""
import csv
import copy
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TABLES = {
    "Extract": ("marks.csv", {"X": float, "Y": float, "Point": int}),
    "Library": ("catalog.csv", {}),
    "Together": ("shared_work.csv", {}),
    "Publications": ("records.csv", {"Names": int, "PairCredits": int}),
    "Topics": ("record_themes.csv", {}),
    "Credits": ("record_contributors.csv", {}),
    "Connections": ("pairs.csv", {"Shared": int}),
}
INK, BLUE, RUST, MUTED, LINE = "#102F44","#087876","#C17531","#486171","#D3E1E5"
doc = ET.parse(ROOT/"src/network.twb")
book = doc.getroot()
sub=ET.SubElement
sub(book.find("document-format-change-manifest"), "SortTagCleanup")
book.set("xmlns:user","http://www.tableausoftware.com/xml/user")
sources,sheets,boards,windows = [book.find(k) for k in ("datasources","worksheets","dashboards","windows")]
original=windows.find("window[@class='worksheet']")
windows.remove(original)
backup_board=boards[1]
backup_window=windows[1]
boards.remove(backup_board)
windows.remove(backup_window)
actions=ET.Element("actions")
book.insert(list(book).index(sheets),actions)
base=sources.find("datasource/connection")
view_fits={}
# Five dashboards share Library filters. Pair filters use their own group.
FILTERS=("Year","Topic","Type","Author","Class","Product","Team","PDF","Credit")
PAIR_FILTERS=("Year","Researcher","Group","Topic","Type")
HUE="#456997"

def rule(style, element, **attrs):
    r = sub(style, "style-rule", element=element)
    for k,v in attrs.items():
        sub(r,"format",attr=k.replace("_","-"),value=str(v))
    return r


def fmt(r,attr,value,**extra):
    sub(r,"format",{"attr":attr,"value":str(value),**extra})


def dimensions(name):
    filename, types = TABLES[name]
    with (ROOT/"output"/filename).open(encoding="utf-8-sig",newline="") as fh:
        return list(csv.DictReader(fh)),types


def source(name):
    records, types = dimensions(name)
    ds = sub(sources,"datasource",caption=name,inline="true",name=name,version="18.1")
    conn = copy.deepcopy(base)
    conn.set("tablename",name)
    conn.find("relation").set("name",name)
    conn.find("relation").set("table","[Extract].["+name+"]")
    ds.append(conn)
    for key in records[0]:
        dtype = {int:"integer",float:"real",str:"string"}[types.get(key,str)]
        sub(ds,"column",datatype=dtype,name="["+key+"]",
            role="measure" if key in types else "dimension",
            type="quantitative" if key in types else "nominal")
    return ds


data = {name:source(name) for name in ("Library","Together")}
for ds in sources:
    raw = ds.find("connection")
    rel = raw.find("relation")
    raw.remove(rel)
    ds.remove(raw)
    wrapper = ET.Element("connection", {"class":"federated"})
    ds.insert(0,wrapper)
    named = sub(sub(wrapper,"named-connections"),"named-connection",
                caption=ds.get("caption"), name="hyper."+ds.get("name").lower())
    named.append(raw)
    rel.set("connection",named.get("name"))
    wrapper.append(rel)
catalog,_=dimensions("Library")
def order_for(field):
    buckets=defaultdict(set)
    for r in (dimensions("Together")[0] if field=="Pair" else catalog):
        buckets[r[field]].add(r["ID"])
    if field in {"Posted","Publication"}:
        return list(buckets)
    if field=="Year":
        return sorted(buckets)
    return sorted(buckets,key=lambda a:(-len(buckets[a]),a))



def worksheet(title, table, rows, cols, measure, mark="Bar", color=BLUE, by=None, label=True,
              hidden=(), width=0, extra=(), tooltip="", size=None, sorted_fields=(), fit="entire-view", exclude=(), widths=None, font=10):
    records, types = dimensions(table)
    sheet = sub(sheets,"worksheet", name=title)
    sub(sub(sub(sub(sheet,"layout-options"),"title"),"formatted-text"),"run",bold="true",fontsize="14").text=title
    grid = sub(sheet,"table")
    view = sub(grid,"view")
    sub(sub(view,"datasources"),"datasource",caption=table,name=table)
    deps = sub(view,"datasource-dependencies",datasource=table)
    quick=FILTERS if table=="Library" else PAIR_FILTERS
    fields = list(dict.fromkeys(k for k in [*rows,*cols,measure,by,*extra,*quick,*(k for k,v in exclude)] if k))
    for column in data[table].findall("column"):
        if column.get("name")[1:-1] in fields:
            deps.append(copy.deepcopy(column))
    refs = {}
    for key in fields:
        if key=="ID" and measure=="ID":
            alias="[ctd:ID:qk]"
            sub(deps,"column-instance",column="[ID]",derivation="CountD",
                name=alias,pivot="key",type="quantitative")
            refs[key]="["+table+"]."+alias
            continue
        metric = key in types
        alias = ("[sum:"+key+":qk]" if metric else "[none:"+key+":nk]")
        sub(deps,"column-instance",column="["+key+"]",derivation="Sum" if metric else "None",
            name=alias,pivot="key",type="quantitative" if metric else "nominal")
        refs[key] = "["+table+"]."+alias
    selected=[]
    for group,key in enumerate(quick,10 if table=="Library" else 20):
        f=sub(view,"filter",{"class":"categorical","column":refs[key],"filter-group":str(group)})
        sub(f,"groupfilter",{"function":"level-members","level":"[none:"+key+":nk]",
            "user:ui-enumeration":"all","user:ui-marker":"enumerate"})
        selected.append(key)
    for key,val in exclude:
        f=sub(view,"filter",{"class":"categorical","column":refs[key]})
        sub(f,"groupfilter",{"function":"member","level":"[none:"+key+":nk]",
            "member":'"'+val+'"',"user:ui-enumeration":"inclusive","user:ui-marker":"enumerate"})
        selected.append(key)
    for key in sorted_fields:
        dictionary = sub(sub(view,"manual-sort",column=refs[key],direction="ASC"),"dictionary")
        for v in order_for(key):
            sub(dictionary,"bucket").text='"'+v+'"'
    if selected:
        sl=sub(view,"slices")
        for key in selected:
            sub(sl,"column").text=refs[key]
    sub(view,"aggregation",value="true")
    style = sub(grid,"style")
    axis = rule(style,"axis",line_visibility="off")
    labels = rule(style,"label",font_size=font,color=INK)
    header = rule(style,"header",border_style="none")
    if width and rows:
        fmt(header,"width",width,field=refs[rows[0]])
    for direction, fields_in_view in (("rows", rows),("cols", cols)):
        for key in fields_in_view:
            if key in types or key in hidden or key=="ID":
                fmt(axis,"display","false",field=refs[key],scope=direction,**{"class":"0"})
            if key in hidden:
                fmt(labels,"display","false",field=refs[key])
    ws = rule(style,"worksheet")
    fmt(ws,"display-field-labels","false",scope="rows")
    fmt(ws,"display-field-labels","false",scope="cols")
    for key,pixels in (widths or {}).items():
        fmt(header, "width", pixels, field=refs[key])
        fmt(labels, "font-size", font, field=refs[key])
    rule(style,"gridline",line_visibility="off")
    rule(style,"zeroline",line_visibility="off")
    cell=rule(style,"cell",font_size=font,border_style="none")
    if by:
        fmt(cell,"text-align","center")
    if by:
        sub(rule(style,"mark"),"encoding",attr="color",field=refs[by],
            type="interpolated",min="0",max="45",palette="blue")
    pane = sub(sub(grid,"panes"),"pane")
    sub(sub(pane,"view"),"breakdown",value="auto")
    sub(pane,"mark",{"class":mark})
    channels = sub(pane,"encodings")
    if by:
        sub(channels,"color",column=refs[by])
    if measure and label:
        sub(channels,"text",column=refs[measure])
    for key in extra:
        sub(channels,"tooltip" if key in types else "lod",column=refs[key])
    if tooltip:
        tip = sub(sub(pane,"customized-tooltip"),"formatted-text")
        for i,line in enumerate(tooltip.split("|")):
            for k,v in refs.items():
                line = line.replace("{"+k+"}","<"+v+">")
            sub(tip,"run",bold="true" if not i else "false").text=("" if not i else "\n")+line
    s = rule(sub(pane,"style"),"mark",mark_labels_show="true" if label else "false",
             mark_labels_cull="false",mark_labels_mode="all")
    if not by:
        fmt(s,"mark-color","#76baba" if table in ("Recurring","Threshold") else color)
    if size:
        fmt(s,"size",size)
    for tag, names in [("rows",rows),("cols",cols)]:
        text = " / ".join(refs[key] for key in names)
        sub(grid,tag).text = "("+text+")" if len(names)>1 else text
    view_fits[title] = fit
    return title



def shelf(name,table="Library"):
    return worksheet(name,table,["Posted","Publication"],[], "Source",
        mark="Automatic",extra=("Title","Byline","Subjects","URL","ID"),sorted_fields=("Posted","Publication"),
        widths={"Posted":98,"Publication":776},fit="fit-width",font=10,
        tooltip="{Title}|{Byline}|{Subjects}|Posted {Posted}  ·  Select the publication type to open NWEA")

def bars(title,field,width,color=BLUE,fit="entire-view",exclude=(),font=10):
    return worksheet(title,"Library",[field],["ID"],"ID",color=color,width=width,
        sorted_fields=(field,),size=.93,tooltip="{"+field+"}|{ID} publications",fit=fit,exclude=exclude,font=font)

ledger=shelf("Publication list")
annual=worksheet("Posting year","Library",["ID"],["Year"],"ID",
    color=BLUE,size=.68,tooltip="{Year}|{ID} publications")
classes=bars("Publication classes","Class",183,HUE,font=9)
subjects=bars("Research subjects","Topic",275,BLUE,font=9)
types=bars("Publication formats","Type",152,BLUE, font=9)
products=bars("Product coverage","Product",260,HUE,font=9)
roster=bars("Original research team","Author",192,BLUE,exclude=(("Roster","RPP team"),))
everyone=bars("Contributors by publication count","Author",221,HUE,fit="fit-width",exclude=(("Named","Yes"),))
matrix=worksheet("Topic and format","Library",["Topic"],["Format"],"ID",mark="Square",by="ID",
    sorted_fields=("Topic","Format"),width=270,size=1.8,font=9,extra=("Type",),
    tooltip="{Topic}|{Type}|{ID} distinct entries")
matrix_list=shelf("Publications in selected cells")
joint=worksheet("Research pairs","Together",["Pair"],["ID"],"ID",width=427,
    sorted_fields=("Pair",),size=.95,fit="fit-width",
    tooltip="{Pair}|{ID} shared entries|Select the bar to see the publications.")
joint_list=shelf("Shared publications","Together")
W,H=1160,760

class Page:
    def __init__(self,title,deck,view,fields,table="Library"):
        self.name=title
        dash=sub(boards,"dashboard",name=title)
        sub(dash,"style")
        sub(dash,"size",minheight=str(H),maxheight=str(H),minwidth=str(W),maxwidth=str(W))
        self.zones=sub(dash,"zones")
        self.zone(0,0,W,H,kind="layout-basic")
        window=sub(windows,"window",{"class":"dashboard","name":title})
        self.views=sub(window,"viewpoints")
        sub(window,"active",id="-1")
        sub(window,"device-preview")
        self.zone(0,0,W,62,kind="text",content=(" ",1,INK,False),bg=INK)
        self.text(24,15,560,40,title,20,"#FFFFFF",True)
        self.text(830,22,310,28,"NWEA Research Works    /    Dec 2026",11,"#D7EDEA",True)
        self.text(26,71,1110,29,deck,10,MUTED)
        gap=16
        unit=(W-52-gap*(len(fields)-1))/sum(t[1] for t in fields)
        x=26
        for field,scale in fields:
            width=round(unit*scale)
            z=self.zone(x,98,width,52,kind="filter")
            z.attrib.update(name=view,mode="checkdropdown",param="["+table+"].[none:"+field+":nk]")
            x+=gap+width
        self.line(26,154,W-52)
        self.line(26,H-40,W-52)
        self.text(26,H-29,1110,25,"NWEA Research Library    /    325 entries in this extract    ·    Dates refer to website postings. A brief and its appendix may have separate entries.",9,MUTED)

    def zone(self,x,y,w,h,kind=None,view=None,content=None,bg=None):
        params=dict(id=str(len(self.zones)+1),x=str(round(x/W*100000)),y=str(round(y/H*100000)),
                    w=str(round(w/W*100000)),h=str(round(h/H*100000)))
        if kind:
            params["type-v2"]=kind
        if view:
            params.update({"name":view,"show-title":"false"})
        z=sub(self.zones,"zone",params)
        if content:
            txt,size,color,bold=content
            sub(sub(z,"formatted-text"),"run",fontsize=str(size),fontcolor=color,
                bold="true" if bold else "false").text=txt
        style=sub(z,"zone-style")
        fmt(style,"margin",0)
        fmt(style,"padding",0)
        if bg:
            fmt(style,"background-color",bg)
        return z

    def line(self,x,y,w):
        self.zone(x,y,w,1,kind="text",content=(" ",1,INK,False),bg=LINE)

    def text(self,x,y,w,h,txt,size=11,color=INK,bold=False):
        self.zone(x,y,w,h,kind="text",content=(txt,size,color,bold))

    def chart(self,x,y,w,h,view):
        self.zone(x,y,w,h,view=view)
        sub(sub(self.views,"viewpoint",name=view),"zoom",type=view_fits[view])



filters=[("Year",.63),("Topic",1.55),("Type",1.12),("Author",1.15),("Product",1.12),("Team",.84)]
pub=Page("Publications","Newest postings first. Hover over the publication type for full details. Select it to open the original page.",ledger,
    [("Year",.62),("Topic",1.26),("Type",1.05),("Author",1.05),("Class",1.05),("PDF",.74),("Credit",.77)])
pub.text(28,167,95,23,"Posted",10,BLUE,True)
pub.text(127,167,765,23,"Publication",10,BLUE,True)
pub.text(902,167,199,23,"Type and source",10,BLUE,True)
pub.chart(25,193,1112,515,ledger)
counts=Page("Counts and trends","Use the filters to compare entries by posting year, class and topic. A publication may cover several topics.",annual,filters)
counts.text(26,168,486,30,"Year posted",14,INK,True)
counts.chart(24,204,458,179,annual)
counts.line(26,394,450)
counts.text(26,411,452,32,"Publication class",14,INK,True)
counts.chart(24,452,458,246,classes)
counts.text(515,168,580,30,"Research topics",14,INK,True)
counts.chart(513,201,622,504,subjects)
H=785
mx=Page("Topic matrix","Select a cell to see publications below. Select the same cell again to clear. Hover for full topic and publication type.",matrix,filters)
mx.chart(25,162,1110,459,matrix)
mx.line(26,626,1108)
mx.text(26,628,1000,28,"Matching publications",13,INK,True)
mx.chart(25,658,1111,81,matrix_list)
H=760
pairs=Page("Shared work","Find a researcher in either position. Select a bar to see the pair’s publications below. Select a publication type to open the source.",joint,
    [("Researcher",1.25),("Group",1.22),("Year",.6),("Topic",1.45),("Type",1.05)],"Together")
pairs.text(26,166,1095,32,"Shared publications by pair",14,INK,True)
pairs.chart(25,199,1110,258,joint)
pairs.line(26,470,1108)
pairs.text(26,477,1110,33,"Publications with two or more contributors",13,INK,True)
pairs.chart(25,515,1111,190,joint_list)
people=Page("Contributors","The left chart uses the original 22-person roster. The right chart includes all credited contributors in the selected publications.",roster,filters)
people.text(26,172,499,30,"RPP team",14,INK,True)
people.text(575,172,500,30,"All contributors",14,INK,True)
people.chart(24,210,511,494,roster)
people.chart(573,210,560,494,everyone)
formats=Page("Formats and products","The publication type comes from the library. Unspecified means the entry has no product label.",types,
    [("Year",.75),("Topic",1.55),("Author",1.25),("Class",1.15),("PDF",.86),("Credit",.86)])
formats.text(26,173,515,30,"Publication types",14,INK,True)
formats.chart(24,211,526,490,types)
formats.text(589,173,494,30,"Product labels",14,INK,True)
formats.chart(585,211,550,260,products)
formats.line(588,490,543)
formats.text(589,510,515,30,"How entries are counted",13,INK,True)
formats.text(589,556,514,102,"An entry can appear under more than one type. Each chart counts distinct publication IDs within a category. Some publications list two products together, which appear under a combined label.",11,MUTED)
for i,(name,board) in enumerate([(ledger,pub),(matrix_list,mx),(joint_list,pairs)]):
    a=sub(actions,"action",name="[ReadEntry"+str(i)+"]",caption="Read on NWEA")
    sub(a,"activation",type="on-select")
    sub(a,"source",dashboard=board.name,type="sheet",worksheet=name)
    sub(a,"link",{"caption":"Read on NWEA","expression":"<[URL]~na>","url-escape":"false"})
for source_sheet,page,key in [(matrix,mx,"FindPublications"),(joint,pairs,"PairPublications")]:
    a=sub(actions,"action",name="["+key+"]",caption="Select matching publications")
    sub(a,"activation",{"auto-clear":"true","type":"on-select"})
    sub(a,"source",dashboard=page.name,type="sheet",worksheet=source_sheet)
    cmd=sub(a,"command",command="tsc:tsl-filter")
    sub(cmd,"param",name="special-fields",value="all")
    sub(cmd,"param",name="target",value=page.name)
boards.append(backup_board)
windows.append(backup_window)
windows.append(original)
for title,fit in view_fits.items():
    win=copy.deepcopy(original)
    win.set("name",title)
    win.set("hidden","true")
    win.find("viewpoint/zoom").set("type",fit)
    windows.append(win)
ET.indent(doc,space="  ")
definition=ET.tostring(book,encoding="utf-8",xml_declaration=True)
ET.fromstring(definition)
