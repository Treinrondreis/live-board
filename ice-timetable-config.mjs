export const iceTimetableGroups={
 berlin:{berlin:['141','143','145','147','149','241','243'],amsterdam:['140','142','144','146','148','240','242']},
 frankfurt:{frankfurt:['121','123','125','127','129','221','225'],amsterdam:['120','122','124','126','128','220','222','224']}
};
export const iceTimetableNumbers=[...new Set(Object.values(iceTimetableGroups).flatMap(group=>Object.values(group).flat()))];
