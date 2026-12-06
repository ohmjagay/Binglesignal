// City check for the Featured 15 setup form. Offline and private: nothing a reader types is sent anywhere to check it.
// It forgives capital letters, extra spaces, punctuation ("St. Louis" = "st louis") and small spelling mistakes ("senfransisco" = San Francisco),
// and it checks the city against the chosen state. The list holds the cities and well-known suburbs a business reader is most likely to live in;
// a city that is not on it is never refused, the reader can keep what they typed (see resolveCity: status "unknown").
export const STATE_LIST = 'AL:Alabama,AK:Alaska,AZ:Arizona,AR:Arkansas,CA:California,CO:Colorado,CT:Connecticut,DE:Delaware,DC:District of Columbia,FL:Florida,GA:Georgia,HI:Hawaii,ID:Idaho,IL:Illinois,IN:Indiana,IA:Iowa,KS:Kansas,KY:Kentucky,LA:Louisiana,ME:Maine,MD:Maryland,MA:Massachusetts,MI:Michigan,MN:Minnesota,MS:Mississippi,MO:Missouri,MT:Montana,NE:Nebraska,NV:Nevada,NH:New Hampshire,NJ:New Jersey,NM:New Mexico,NY:New York,NC:North Carolina,ND:North Dakota,OH:Ohio,OK:Oklahoma,OR:Oregon,PA:Pennsylvania,RI:Rhode Island,SC:South Carolina,SD:South Dakota,TN:Tennessee,TX:Texas,UT:Utah,VT:Vermont,VA:Virginia,WA:Washington,WV:West Virginia,WI:Wisconsin,WY:Wyoming'
  .split(',').map((pair) => pair.split(':'));
export const STATE_NAME = Object.fromEntries(STATE_LIST);
const STATE_BY_NAME = Object.fromEntries(STATE_LIST.map(([abbr, name]) => [name.toLowerCase(), abbr]));

const RAW = {
  AL: 'Birmingham|Montgomery|Mobile|Huntsville|Tuscaloosa|Hoover|Dothan|Auburn|Decatur|Madison|Florence|Gadsden|Vestavia Hills|Prattville|Phenix City|Opelika|Alabaster|Bessemer|Enterprise|Homewood',
  AK: 'Anchorage|Fairbanks|Juneau|Sitka|Ketchikan|Wasilla|Kenai|Kodiak|Bethel|Palmer',
  AZ: 'Phoenix|Tucson|Mesa|Chandler|Scottsdale|Glendale|Gilbert|Tempe|Peoria|Surprise|Yuma|Avondale|Flagstaff|Goodyear|Lake Havasu City|Buckeye|Casa Grande|Sierra Vista|Maricopa|Prescott|Sedona|Paradise Valley|Fountain Hills|Queen Creek',
  AR: 'Little Rock|Fort Smith|Fayetteville|Springdale|Jonesboro|North Little Rock|Conway|Rogers|Pine Bluff|Bentonville|Hot Springs|Benton|Texarkana|Sherwood|Jacksonville|Russellville|Bella Vista|West Memphis|Paragould|Cabot',
  CA: 'Los Angeles|San Diego|San Jose|San Francisco|Fresno|Sacramento|Long Beach|Oakland|Bakersfield|Anaheim|Santa Ana|Riverside|Stockton|Irvine|Chula Vista|Fremont|San Bernardino|Modesto|Fontana|Oxnard|Moreno Valley|Huntington Beach|Glendale|Santa Clarita|Garden Grove|Oceanside|Rancho Cucamonga|Santa Rosa|Ontario|Elk Grove|Corona|Lancaster|Palmdale|Salinas|Hayward|Pomona|Sunnyvale|Escondido|Torrance|Pasadena|Orange|Fullerton|Roseville|Visalia|Thousand Oaks|Concord|Simi Valley|Santa Clara|Victorville|Vallejo|Berkeley|Fairfield|Santa Monica|Carlsbad|Palo Alto|Mountain View|Menlo Park|Redwood City|Cupertino|San Mateo|Santa Barbara|San Luis Obispo|Santa Cruz|Napa|Walnut Creek|Pleasanton|Davis|Burbank|Culver City|Beverly Hills|Malibu|Newport Beach|Costa Mesa|Temecula|El Segundo|South San Francisco|Milpitas|Los Gatos|Redondo Beach|Manhattan Beach|Laguna Beach|Sausalito|Mill Valley|San Rafael|Petaluma|Livermore|San Ramon|Dublin|Foster City|Burlingame|San Carlos|Belmont|Los Altos|Saratoga|Campbell|Half Moon Bay',
  CO: 'Denver|Colorado Springs|Aurora|Fort Collins|Lakewood|Thornton|Arvada|Westminster|Pueblo|Centennial|Boulder|Greeley|Longmont|Loveland|Broomfield|Grand Junction|Castle Rock|Commerce City|Parker|Littleton|Northglenn|Brighton|Englewood|Wheat Ridge|Fountain|Lafayette|Louisville|Golden|Durango|Aspen|Vail|Breckenridge|Steamboat Springs',
  CT: 'Bridgeport|New Haven|Stamford|Hartford|Waterbury|Norwalk|Danbury|New Britain|West Hartford|Greenwich|Hamden|Meriden|Bristol|Fairfield|Manchester|West Haven|Milford|Stratford|East Hartford|Middletown|Wallingford|Southington|Shelton|Norwich|Torrington|Trumbull|Glastonbury|Westport|New Canaan|Darien|Ridgefield|Storrs',
  DE: 'Wilmington|Dover|Newark|Middletown|Smyrna|Milford|Seaford|Georgetown|Elsmere|New Castle|Lewes|Rehoboth Beach',
  DC: 'Washington',
  FL: 'Jacksonville|Miami|Tampa|Orlando|St. Petersburg|Hialeah|Port St. Lucie|Cape Coral|Tallahassee|Fort Lauderdale|Pembroke Pines|Hollywood|Gainesville|Miramar|Coral Springs|Clearwater|Palm Bay|Pompano Beach|West Palm Beach|Lakeland|Davie|Miami Gardens|Sunrise|Boca Raton|Deltona|Plantation|Fort Myers|Palm Coast|Largo|Deerfield Beach|Melbourne|Boynton Beach|Lauderhill|Weston|Kissimmee|Homestead|Delray Beach|Daytona Beach|Tamarac|North Port|Ocala|Sarasota|Naples|Pensacola|Panama City|Coral Gables|Miami Beach|Key West|Winter Park|Jupiter|Palm Beach|Doral|Aventura|Bradenton|St. Augustine|Fort Pierce|Vero Beach|Sanford|Wesley Chapel|Brandon',
  GA: 'Atlanta|Augusta|Columbus|Macon|Savannah|Athens|Sandy Springs|Roswell|Johns Creek|Albany|Warner Robins|Alpharetta|Marietta|Valdosta|Smyrna|Dunwoody|Brookhaven|Peachtree City|Gainesville|Newnan|Dalton|Kennesaw|Decatur|Duluth|Lawrenceville|Stockbridge|Milton|Cumming|Canton|Woodstock|Peachtree Corners|Tucker|Douglasville|Carrollton|Rome|Statesboro',
  HI: 'Honolulu|Hilo|Kailua|Pearl City|Waipahu|Kaneohe|Kapolei|Kahului|Lahaina|Kihei|Lihue|Wailuku|Mililani|Ewa Beach',
  ID: "Boise|Meridian|Nampa|Idaho Falls|Pocatello|Caldwell|Coeur d'Alene|Twin Falls|Lewiston|Post Falls|Rexburg|Eagle|Moscow|Kuna|Ammon|Chubbuck|Hayden|Mountain Home|Blackfoot|Garden City|Jerome|Sandpoint|Ketchum|Sun Valley",
  IL: 'Chicago|Aurora|Joliet|Naperville|Rockford|Elgin|Springfield|Peoria|Champaign|Waukegan|Cicero|Bloomington|Arlington Heights|Evanston|Decatur|Schaumburg|Bolingbrook|Palatine|Skokie|Des Plaines|Orland Park|Tinley Park|Oak Lawn|Berwyn|Mount Prospect|Normal|Wheaton|Hoffman Estates|Oak Park|Downers Grove|Elmhurst|Glenview|Lombard|Buffalo Grove|Bartlett|Urbana|Quincy|Crystal Lake|Plainfield|Streamwood|Carol Stream|Romeoville|Rock Island|Hanover Park|Carpentersville|Wheeling|Park Ridge|Addison|Northbrook|Highland Park|Lake Forest|Moline|Carbondale',
  IN: 'Indianapolis|Fort Wayne|Evansville|South Bend|Carmel|Fishers|Bloomington|Hammond|Gary|Lafayette|Muncie|Terre Haute|Kokomo|Noblesville|Anderson|Greenwood|Elkhart|Mishawaka|Lawrence|Jeffersonville|Columbus|Portage|New Albany|Richmond|Westfield|Valparaiso|Goshen|Michigan City|West Lafayette|Merrillville|Crown Point|Franklin|Zionsville|Plainfield',
  IA: 'Des Moines|Cedar Rapids|Davenport|Sioux City|Iowa City|Waterloo|Ames|West Des Moines|Council Bluffs|Ankeny|Dubuque|Urbandale|Cedar Falls|Marion|Bettendorf|Mason City|Marshalltown|Clinton|Burlington|Ottumwa|Fort Dodge|Muscatine|Coralville|Johnston|North Liberty|Altoona|Waukee',
  KS: 'Wichita|Overland Park|Kansas City|Olathe|Topeka|Lawrence|Shawnee|Manhattan|Lenexa|Salina|Hutchinson|Leavenworth|Leawood|Dodge City|Garden City|Emporia|Derby|Junction City|Prairie Village|Hays|Liberal|Gardner|Pittsburg|Newton|Great Bend|McPherson|El Dorado|Ottawa|Arkansas City|Merriam',
  KY: 'Louisville|Lexington|Bowling Green|Owensboro|Covington|Richmond|Georgetown|Florence|Hopkinsville|Nicholasville|Elizabethtown|Henderson|Frankfort|Independence|Jeffersontown|Paducah|Radcliff|Ashland|Murray|Erlanger|Danville|Fort Thomas|Newport|Shively|Berea|Shelbyville|Glasgow|Winchester|Lyndon',
  LA: 'New Orleans|Baton Rouge|Shreveport|Lafayette|Lake Charles|Kenner|Bossier City|Monroe|Alexandria|Houma|Marrero|Central|Laplace|New Iberia|Slidell|Metairie|Hammond|Ruston|Sulphur|Natchitoches|Thibodaux|Covington|Mandeville|Opelousas|Zachary|Gretna|Harvey',
  ME: 'Portland|Lewiston|Bangor|South Portland|Auburn|Biddeford|Sanford|Saco|Westbrook|Augusta|Waterville|Brunswick|Scarborough|Falmouth|Kennebunk|Bar Harbor|Camden|Rockland|Belfast|Orono|Freeport|Bath',
  MD: 'Baltimore|Columbia|Germantown|Silver Spring|Waldorf|Frederick|Ellicott City|Glen Burnie|Gaithersburg|Rockville|Bethesda|Bowie|Hagerstown|Annapolis|College Park|Salisbury|Laurel|Greenbelt|Cumberland|Westminster|Hyattsville|Takoma Park|Easton|Towson|Severn|Odenton|Potomac|Chevy Chase|Ocean City|Aberdeen|Bel Air|Cambridge|Pasadena',
  MA: 'Boston|Worcester|Springfield|Cambridge|Lowell|Brockton|Quincy|Lynn|New Bedford|Fall River|Newton|Lawrence|Somerville|Framingham|Haverhill|Waltham|Malden|Brookline|Plymouth|Medford|Taunton|Chicopee|Weymouth|Revere|Peabody|Methuen|Barnstable|Pittsfield|Arlington|Attleboro|Salem|Everett|Westfield|Leominster|Fitchburg|Beverly|Holyoke|Marlborough|Woburn|Amherst|Braintree|Shrewsbury|Northampton|Chelsea|Dedham|Natick|Burlington|Lexington|Concord|Needham|Wellesley|Watertown|Milford|Andover|Gloucester|Nantucket|Provincetown',
  MI: 'Detroit|Grand Rapids|Warren|Sterling Heights|Ann Arbor|Lansing|Flint|Dearborn|Livonia|Troy|Westland|Farmington Hills|Kalamazoo|Wyoming|Southfield|Rochester Hills|Taylor|Pontiac|St. Clair Shores|Royal Oak|Novi|Dearborn Heights|Battle Creek|Saginaw|Kentwood|East Lansing|Roseville|Portage|Midland|Lincoln Park|Muskegon|Bloomfield Hills|Birmingham|Holland|Traverse City|Jackson|Bay City|Okemos|Auburn Hills|Brighton|Plymouth|Northville|Grosse Pointe|Mount Pleasant',
  MN: 'Minneapolis|St. Paul|Rochester|Duluth|Bloomington|Brooklyn Park|Plymouth|Maple Grove|Woodbury|St. Cloud|Eagan|Eden Prairie|Coon Rapids|Burnsville|Blaine|Lakeville|Minnetonka|Apple Valley|Edina|St. Louis Park|Mankato|Moorhead|Shakopee|Maplewood|Cottage Grove|Richfield|Roseville|Inver Grove Heights|Andover|Brooklyn Center|Savage|Oakdale|Fridley|Winona|Shoreview|Ramsey|Chanhassen|Hopkins|Stillwater|Wayzata',
  MS: "Jackson|Gulfport|Southaven|Biloxi|Hattiesburg|Olive Branch|Tupelo|Meridian|Greenville|Madison|Clinton|Horn Lake|Pearl|Ridgeland|Starkville|Columbus|Oxford|Vicksburg|Pascagoula|Brandon|Natchez|Gautier|Ocean Springs|Laurel|Clarksdale|Greenwood|Cleveland|Flowood|Canton|D'Iberville",
  MO: "Kansas City|St. Louis|Springfield|Columbia|Independence|Lee's Summit|O'Fallon|St. Joseph|St. Charles|St. Peters|Blue Springs|Florissant|Joplin|Chesterfield|Jefferson City|Cape Girardeau|Wildwood|University City|Ballwin|Raytown|Liberty|Wentzville|Mehlville|Kirkwood|Maryland Heights|Hazelwood|Gladstone|Grandview|Belton|Webster Groves|Sedalia|Ferguson|Arnold|Rolla|Clayton|Creve Coeur|Branson|Ozark|Nixa|Lake St. Louis",
  MT: 'Billings|Missoula|Great Falls|Bozeman|Butte|Helena|Kalispell|Havre|Anaconda|Miles City|Belgrade|Livingston|Laurel|Whitefish|Lewistown|Sidney|Glendive|Columbia Falls|Polson|Hamilton|Dillon|Big Sky',
  NE: 'Omaha|Lincoln|Bellevue|Grand Island|Kearney|Fremont|Hastings|Norfolk|North Platte|Columbus|Papillion|La Vista|Scottsbluff|South Sioux City|Beatrice|Lexington|Gering|Alliance|Blair|York|McCook|Nebraska City|Seward|Crete|Sidney|Plattsmouth|Schuyler|Ralston|Wayne',
  NV: 'Las Vegas|Henderson|Reno|North Las Vegas|Sparks|Carson City|Fernley|Elko|Mesquite|Boulder City|Fallon|Winnemucca|West Wendover|Ely|Yerington|Carlin|Lovelock|Wells|Caliente|Incline Village|Spring Creek|Pahrump|Minden|Gardnerville|Summerlin',
  NH: 'Manchester|Nashua|Concord|Derry|Dover|Rochester|Salem|Merrimack|Hudson|Londonderry|Keene|Bedford|Portsmouth|Goffstown|Laconia|Hampton|Milford|Durham|Exeter|Windham|Hooksett|Claremont|Lebanon|Pelham|Somersworth|Hanover|Amherst|Raymond|Conway|Berlin',
  NJ: 'Newark|Jersey City|Paterson|Elizabeth|Lakewood|Edison|Woodbridge|Toms River|Hamilton|Trenton|Clifton|Camden|Brick|Cherry Hill|Passaic|Middletown|Union City|Old Bridge|Gloucester|East Orange|Bayonne|Franklin|North Bergen|Vineland|Union|Piscataway|New Brunswick|Jackson|Wayne|Irvington|Parsippany|Howell|Perth Amboy|Hoboken|Plainfield|West New York|Washington|East Brunswick|Bloomfield|West Orange|Evesham|Bridgewater|South Brunswick|Egg Harbor|Manchester|Hackensack|Sayreville|Mount Laurel|Atlantic City|Princeton|Morristown|Montclair|Red Bank|Fort Lee|Teaneck|Hackettstown|Summit|Short Hills|Englewood|Paramus|Secaucus',
  NM: 'Albuquerque|Las Cruces|Rio Rancho|Santa Fe|Roswell|Farmington|Clovis|Hobbs|Alamogordo|Carlsbad|Gallup|Deming|Los Lunas|Chaparral|Sunland Park|Las Vegas|Portales|Artesia|Lovington|Silver City|Los Alamos|Taos|Espanola|Ruidoso',
  NY: 'New York|Buffalo|Rochester|Yonkers|Syracuse|Albany|New Rochelle|Mount Vernon|Schenectady|Utica|White Plains|Troy|Niagara Falls|Binghamton|Rome|Long Beach|Poughkeepsie|North Tonawanda|Jamestown|Ithaca|Elmira|Newburgh|Middletown|Auburn|Watertown|Glen Cove|Saratoga Springs|Kingston|Peekskill|Lockport|Plattsburgh|Cortland|Oswego|Rye|Brooklyn|Queens|Bronx|Staten Island|Manhattan|Hempstead|Brookhaven|Islip|Huntington|Oyster Bay|Babylon|Smithtown|Garden City|Great Neck|Southampton|East Hampton|Scarsdale|Tarrytown|Armonk|Purchase|Cooperstown|Plainview|Melville|Hauppauge',
  NC: 'Charlotte|Raleigh|Greensboro|Durham|Winston-Salem|Fayetteville|Cary|Wilmington|High Point|Concord|Asheville|Greenville|Gastonia|Jacksonville|Chapel Hill|Rocky Mount|Huntersville|Burlington|Wilson|Kannapolis|Apex|Hickory|Wake Forest|Indian Trail|Mooresville|Goldsboro|Monroe|Salisbury|Holly Springs|Matthews|Sanford|New Bern|Cornelius|Garner|Thomasville|Statesville|Asheboro|Mint Hill|Fuquay-Varina|Kernersville|Morrisville|Boone|Davidson|Pinehurst|Carrboro|Hillsborough|Waxhaw|Weddington',
  ND: "Fargo|Bismarck|Grand Forks|Minot|West Fargo|Williston|Dickinson|Mandan|Jamestown|Wahpeton|Devils Lake|Valley City|Watford City|Grafton|Beulah|Rugby|Horace|Casselton|Harvey|Lincoln",
  OH: 'Columbus|Cleveland|Cincinnati|Toledo|Akron|Dayton|Parma|Canton|Youngstown|Lorain|Hamilton|Springfield|Kettering|Elyria|Lakewood|Cuyahoga Falls|Middletown|Euclid|Newark|Mansfield|Mentor|Beavercreek|Cleveland Heights|Strongsville|Dublin|Fairfield|Findlay|Warren|Lancaster|Lima|Huber Heights|Westerville|Marion|Grove City|Reynoldsburg|Delaware|Brunswick|Upper Arlington|Stow|Gahanna|Westlake|North Olmsted|Fairborn|Massillon|Mason|Bowling Green|North Royalton|Kent|Oxford|Athens|Hudson|Solon|Shaker Heights|Beachwood|Worthington|Powell|Sandusky',
  OK: 'Oklahoma City|Tulsa|Norman|Broken Arrow|Edmond|Lawton|Moore|Midwest City|Enid|Stillwater|Owasso|Bartlesville|Muskogee|Shawnee|Yukon|Bixby|Ardmore|Ponca City|Jenks|Duncan|Del City|Sapulpa|Mustang|Sand Springs|Bethany|Altus|Claremore|El Reno|McAlester|Ada|Durant|Tahlequah|Chickasha|Miami|Glenpool|Okmulgee',
  OR: 'Portland|Salem|Eugene|Gresham|Hillsboro|Beaverton|Bend|Medford|Springfield|Corvallis|Albany|Tigard|Lake Oswego|Keizer|Grants Pass|Oregon City|McMinnville|Redmond|Tualatin|West Linn|Woodburn|Forest Grove|Newberg|Wilsonville|Roseburg|Klamath Falls|Ashland|Milwaukie|Sherwood|Happy Valley|Central Point|Canby|Hermiston|Pendleton|Troutdale|Lebanon|Coos Bay|The Dalles|St. Helens|Dallas|Astoria|Cannon Beach|Hood River',
  PA: 'Philadelphia|Pittsburgh|Allentown|Reading|Scranton|Bethlehem|Lancaster|Harrisburg|Altoona|Erie|York|Wilkes-Barre|Chester|Williamsport|Easton|Lebanon|Hazleton|New Castle|Johnstown|McKeesport|Hermitage|Greensburg|Pottsville|Sharon|Butler|Washington|Meadville|State College|King of Prussia|West Chester|Norristown|Doylestown|Media|Bryn Mawr|Radnor|Wayne|Malvern|Exton|Conshohocken|Blue Bell|Newtown|Bensalem|Cranberry Township|Carlisle|Hershey|Gettysburg|Stroudsburg',
  RI: 'Providence|Warwick|Cranston|Pawtucket|East Providence|Woonsocket|Coventry|Cumberland|North Providence|South Kingstown|West Warwick|Johnston|North Kingstown|Newport|Bristol|Westerly|Smithfield|Lincoln|Central Falls|Portsmouth|Barrington|Middletown|Burrillville|Narragansett|Tiverton',
  SC: 'Charleston|Columbia|North Charleston|Mount Pleasant|Rock Hill|Greenville|Summerville|Sumter|Goose Creek|Hilton Head Island|Florence|Spartanburg|Myrtle Beach|Aiken|Anderson|Greer|Mauldin|Greenwood|North Augusta|Easley|Simpsonville|Hanahan|Lexington|Conway|West Columbia|North Myrtle Beach|Clemson|Fort Mill|Bluffton|Beaufort|Orangeburg|Gaffney|Irmo|Cayce|Lancaster|Newberry|Seneca|Camden|Tega Cay',
  SD: 'Sioux Falls|Rapid City|Aberdeen|Brookings|Watertown|Mitchell|Yankton|Pierre|Huron|Spearfish|Vermillion|Brandon|Box Elder|Madison|Sturgis|Belle Fourche|Harrisburg|Tea|Dell Rapids|Hot Springs|Milbank|Mobridge|Lead|Deadwood',
  TN: 'Nashville|Memphis|Knoxville|Chattanooga|Clarksville|Murfreesboro|Franklin|Jackson|Johnson City|Bartlett|Hendersonville|Kingsport|Collierville|Smyrna|Cleveland|Brentwood|Germantown|Columbia|Spring Hill|La Vergne|Gallatin|Cookeville|Mount Juliet|Lebanon|Morristown|Oak Ridge|Maryville|Bristol|Farragut|Shelbyville|East Ridge|Tullahoma|Dyersburg|Dickson|Sevierville|Gatlinburg|Pigeon Forge|Lakeland|Millington|Arlington|Goodlettsville|Nolensville|Greeneville',
  TX: 'Houston|San Antonio|Dallas|Austin|Fort Worth|El Paso|Arlington|Corpus Christi|Plano|Laredo|Lubbock|Garland|Irving|Amarillo|Grand Prairie|Brownsville|McKinney|Frisco|Pasadena|Killeen|Mesquite|McAllen|Waco|Carrollton|Midland|Denton|Abilene|Odessa|Beaumont|Round Rock|The Woodlands|Richardson|Pearland|College Station|Wichita Falls|Lewisville|Tyler|San Angelo|League City|Allen|Sugar Land|Edinburg|Mission|Longview|Bryan|Pharr|Baytown|Missouri City|Temple|Flower Mound|New Braunfels|North Richland Hills|Conroe|Cedar Park|Atascocita|Georgetown|Mansfield|Victoria|San Marcos|Rowlett|Pflugerville|Port Arthur|Euless|DeSoto|Galveston|Katy|Southlake|Lake Jackson|Kyle|Leander|Rockwall|Coppell|Cypress|Spring|Humble|Bellaire|West University Place|Highland Park|University Park|Addison|Plainview|Texarkana|Sherman|Nacogdoches|Kerrville|Fredericksburg|Boerne|Dripping Springs|Lakeway|Bee Cave|Hutto|Sachse|Colleyville|Grapevine|Keller|Trophy Club|Westlake|Prosper|Celina|Little Elm|The Colony|Wylie|Murphy|Highland Village|Burleson|Cleburne|Weatherford|Granbury',
  UT: 'Salt Lake City|West Valley City|Provo|West Jordan|Orem|Sandy|Ogden|St. George|Layton|South Jordan|Lehi|Millcreek|Taylorsville|Logan|Murray|Draper|Bountiful|Riverton|Herriman|Spanish Fork|Roy|Pleasant Grove|Kearns|Tooele|Cedar City|Midvale|Springville|Eagle Mountain|Cottonwood Heights|Kaysville|Clearfield|Holladay|American Fork|Syracuse|Saratoga Springs|Park City|Heber City|Moab|Lindon|Vineyard|Highland|Alpine|Farmington|Centerville|Washington|Hurricane|Vernal',
  VT: 'Burlington|South Burlington|Rutland|Essex Junction|Barre|Montpelier|Winooski|St. Albans|Newport|Vergennes|Brattleboro|Bennington|Middlebury|Stowe|Woodstock|Manchester|Colchester|Williston|Shelburne|Springfield|St. Johnsbury|Milton|Hartford|Waterbury|Randolph',
  VA: 'Virginia Beach|Chesapeake|Norfolk|Richmond|Newport News|Alexandria|Hampton|Roanoke|Portsmouth|Suffolk|Lynchburg|Harrisonburg|Leesburg|Charlottesville|Danville|Blacksburg|Manassas|Petersburg|Fredericksburg|Winchester|Salem|Staunton|Fairfax|Hopewell|Herndon|Williamsburg|Christiansburg|Waynesboro|Colonial Heights|Radford|Culpeper|Vienna|Falls Church|Reston|Arlington|McLean|Tysons|Ashburn|Sterling|Burke|Springfield|Centreville|Woodbridge|Dumfries|Warrenton|Front Royal|Bristol|Abingdon|Martinsville|Smithfield|Great Falls',
  WA: 'Seattle|Spokane|Tacoma|Vancouver|Bellevue|Kent|Everett|Renton|Spokane Valley|Federal Way|Yakima|Kirkland|Bellingham|Kennewick|Auburn|Pasco|Marysville|Lakewood|Redmond|Shoreline|Richland|Sammamish|Burien|Olympia|Lacey|Edmonds|Bremerton|Puyallup|Longview|Bothell|Lynnwood|Issaquah|Wenatchee|Mount Vernon|Walla Walla|Pullman|Mercer Island|Mukilteo|Bainbridge Island|Gig Harbor|Snohomish|Woodinville|Kenmore|Mill Creek|Port Angeles|Anacortes|Camas|Ellensburg|Moses Lake|Tumwater|Fife|Maple Valley|Covington|Newcastle|Medina|Clyde Hill|Snoqualmie|North Bend|Oak Harbor|Friday Harbor',
  WV: 'Charleston|Huntington|Morgantown|Parkersburg|Wheeling|Weirton|Fairmont|Martinsburg|Beckley|Clarksburg|South Charleston|St. Albans|Vienna|Bluefield|Moundsville|Bridgeport|Oak Hill|Dunbar|Elkins|Nitro|Hurricane|Princeton|Charles Town|Buckhannon|Keyser|New Martinsville|Grafton|Ranson|Point Pleasant|Westover|Shepherdstown|Harpers Ferry|Lewisburg',
  WI: 'Milwaukee|Madison|Green Bay|Kenosha|Racine|Appleton|Waukesha|Eau Claire|Oshkosh|Janesville|West Allis|La Crosse|Sheboygan|Wauwatosa|Fond du Lac|New Berlin|Wausau|Brookfield|Greenfield|Beloit|Franklin|Oak Creek|Manitowoc|West Bend|Sun Prairie|Superior|Stevens Point|Neenah|Fitchburg|Muskego|Watertown|De Pere|Mequon|South Milwaukee|Marshfield|Wisconsin Rapids|Cudahy|Middleton|Menasha|Menomonee Falls|Verona|Whitefish Bay|Glendale|Shorewood|Elkhorn|Lake Geneva|Sturgeon Bay|Hudson|River Falls|Onalaska|Kaukauna|Grafton|Cedarburg|Pewaukee|Hartland|Delafield',
  WY: 'Cheyenne|Casper|Laramie|Gillette|Rock Springs|Sheridan|Green River|Evanston|Riverton|Jackson|Cody|Rawlins|Lander|Torrington|Powell|Douglas|Worland|Buffalo|Wheatland|Newcastle|Thermopolis|Kemmerer|Glenrock|Lusk|Pinedale|Afton|Saratoga|Dubois|Wilson|Teton Village',
};

// Everyday nicknames people really type.
const ALIASES = { sf: ['San Francisco', 'CA'], sanfran: ['San Francisco', 'CA'], nyc: ['New York', 'NY'], newyorkcity: ['New York', 'NY'], la: ['Los Angeles', 'CA'], philly: ['Philadelphia', 'PA'],
  vegas: ['Las Vegas', 'NV'], atl: ['Atlanta', 'GA'], nola: ['New Orleans', 'LA'], dc: ['Washington', 'DC'], washingtondc: ['Washington', 'DC'], chitown: ['Chicago', 'IL'], bigapple: ['New York', 'NY'] };

// "St. Louis", "St Louis" and "Saint Louis" are the same city; so are "Ft. Worth" and "Fort Worth".
const EXPAND = { st: 'saint', ste: 'sainte', ft: 'fort', mt: 'mount' };
export const norm = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const squash = (text) => norm(text).split(' ').filter(Boolean).map((token) => EXPAND[token] || token).join('');

// Spelling distance that counts one swapped pair of letters as a single mistake ("Hosuton").
export function distance(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

const INDEX = Object.entries(RAW).flatMap(([state, names]) => names.split('|').map((name) => ({ name, state, key: squash(name) })));
const BY_STATE = {};
for (const entry of INDEX) (BY_STATE[entry.state] ||= []).push(entry);
export const CITY_COUNT = INDEX.length;
const allowed = (len) => (len <= 4 ? 1 : len <= 8 ? 2 : 3);
export const titleCase = (text) => String(text || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, pre, ch) => pre + ch.toUpperCase());
export const stateFrom = (text) => { const v = String(text || '').trim(); return v.length === 2 && STATE_NAME[v.toUpperCase()] ? v.toUpperCase() : (STATE_BY_NAME[v.toLowerCase()] || ''); };
const label = (e) => ({ city: e.name, state: e.state });

// resolveCity("senfransisco", "CA") -> { status: 'fixed', city: 'San Francisco', state: 'CA' }
//   empty      nothing typed: the city is simply left empty
//   exact      the city is in that state (capitals, spaces and punctuation ignored)
//   fixed      a small spelling mistake was corrected to the one close match in that state
//   other_state  the city exists, but not in the chosen state ({ city, state } = where it is)
//   ambiguous  several equally close matches (suggestions)
//   unknown    not on our list: check the spelling, leave empty, or keep it as typed
export function resolveCity(input, stateInput = '') {
  let raw = String(input || '').trim().replace(/\s+/g, ' ');
  let state = stateFrom(stateInput);
  const tail = raw.match(/^(.*?),\s*([A-Za-z .]+)$/);                     // "Austin, TX" or "austin, texas"
  if (tail && stateFrom(tail[2])) { raw = tail[1].trim(); state = state || stateFrom(tail[2]); }
  if (!raw) return { status: 'empty', city: '', state };
  const key = squash(raw);
  if (key.length < 2) return { status: 'unknown', typed: raw, state, suggestions: [] };

  const nick = ALIASES[key];
  if (nick) return !state || state === nick[1] ? { status: 'exact', city: nick[0], state: nick[1] } : { status: 'other_state', typed: raw, city: nick[0], state: nick[1], chosen: state };

  const pool = state ? (BY_STATE[state] || []) : INDEX;
  const exact = pool.filter((e) => e.key === key);
  if (exact.length === 1) return { status: 'exact', city: exact[0].name, state: exact[0].state };
  if (exact.length > 1) return { status: 'ambiguous', typed: raw, state, suggestions: exact.map(label) };   // Portland with no state chosen

  const limit = allowed(key.length);
  const close = (list, max) => list.map((e) => ({ e, d: distance(key, e.key) })).filter(({ e, d }) => d <= max && e.key[0] === key[0]).sort((x, y) => x.d - y.d || x.e.name.localeCompare(y.e.name));
  const near = close(pool, limit);
  if (near.length && (near.length === 1 || near[0].d < near[1].d)) return { status: 'fixed', typed: raw, city: near[0].e.name, state: near[0].e.state };
  if (near.length > 1) return { status: 'ambiguous', typed: raw, state, suggestions: near.slice(0, 3).map(({ e }) => label(e)) };

  if (state) {                                                              // maybe the state is wrong, not the city
    const elsewhere = INDEX.filter((e) => e.state !== state && (e.key === key || (key.length > 5 && distance(key, e.key) <= Math.max(1, limit - 1) && e.key[0] === key[0])));
    if (elsewhere.length) { const best = elsewhere.sort((x, y) => distance(key, x.key) - distance(key, y.key))[0]; return { status: 'other_state', typed: raw, city: best.name, state: best.state, chosen: state }; }
  }
  const loose = close(pool, limit + 1).slice(0, 3).map(({ e }) => label(e));
  return { status: 'unknown', typed: raw, state, suggestions: loose };
}
